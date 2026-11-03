// Arduino libraries available to sketches: Servo, LiquidCrystal_I2C, Adafruit_SSD1306 (+GFX basics), DHT, Stepper, Wire.
// Libraries talk to the simulator; the matching 3D parts read the results only if they are wired correctly.
import { makeNetLibs } from './netlibs.js';
import { formatNumber } from '../lang/interpreter.js';
import { makeSensorLibs } from './sensorlibs.js';
import { grab, lineArrow, colorBlocks } from './vision.ts';
import { partDef } from '../parts/registry.ts';
import { nodeKey } from '../circuit/netlist.ts';

const text = (x) => (x === undefined ? '' : typeof x.v === 'string' ? x.v : formatNumber(x.v, x.t));

// ---------- tiny raster font for the OLED (rendered once from the system monospace font) ----------
let glyphCache = null;
// Classic 5×7 dot-matrix font for ASCII 0x20–0x7E (5 column bytes per character, bit 0 = top row), the
// character set of HD44780 LCDs. Characters outside it fall back to a rasterised system font.
const FONT5X7 = (
  '0000000000 00005F0000 0007000700 147F147F14 242A7F2A12 2313086462 3649552250 0005030000 001C224100 0041221C00 '
  + '082A1C2A08 08083E0808 0050300000 0808080808 0060600000 2010080402 3E5149453E 00427F4000 4261514946 2141454B31 '
  + '1814127F10 2745454539 3C4A494930 0171090503 3649494936 064949291E 0036360000 0056360000 0008142241 1414141414 '
  + '4122140800 0201510906 324979413E 7E1111117E 7F49494936 3E41414122 7F4141221C 7F49494941 7F09090101 3E41415132 '
  + '7F0808087F 00417F4100 2040413F01 7F08142241 7F40404040 7F0204027F 7F0408107F 3E4141413E 7F09090906 3E4151215E '
  + '7F09192946 4649494931 01017F0101 3F4040403F 1F2040201F 7F2018207F 6314081463 0304780403 6151494543 00007F4141 '
  + '0204081020 41417F0000 0402010204 4040404040 0001020400 2054545478 7F48444438 3844444420 384444487F 3854545418 '
  + '087E090102 081454543C 7F08040478 00447D4000 2040443D00 007F102844 00417F4000 7C04180478 7C08040478 3844444438 '
  + '7C14141408 081414187C 7C08040408 4854545420 043F444020 3C4040207C 1C2040201C 3C4030403C 4428102844 0C5050503C '
  + '4464544C44 0008364100 00007F0000 0041360800 0804081008'
).split(' ');
export function glyph(ch) {
  if (!glyphCache) glyphCache = new Map();
  if (glyphCache.has(ch)) return glyphCache.get(ch);
  const code = ch.charCodeAt(0);
  if (code >= 0x20 && code <= 0x7e) {
    const cols = FONT5X7[code - 0x20].match(/../g).map((h) => parseInt(h, 16));
    const bits = Array.from({ length: 7 }, (_, y) => cols.map((c) => (c >> y) & 1));
    glyphCache.set(ch, bits);
    return bits;
  }
  const W = 5, H = 7, S = 12;
  const c = document.createElement('canvas');
  c.width = W * S; c.height = H * S;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#000'; ctx.fillRect(0, 0, c.width, c.height);
  ctx.fillStyle = '#fff';
  ctx.font = `bold ${H * S * 1.08}px "Consolas", "Courier New", monospace`;
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'center';
  ctx.fillText(ch, c.width / 2, c.height * 0.86);
  const img = ctx.getImageData(0, 0, c.width, c.height).data;
  const bits = [];
  for (let y = 0; y < H; y++) {
    const row = [];
    for (let x = 0; x < W; x++) {
      let sum = 0;
      for (let yy = 0; yy < S; yy++) for (let xx = 0; xx < S; xx++) sum += img[((y * S + yy) * c.width + x * S + xx) * 4];
      row.push(sum / (S * S * 255) > 0.3 ? 1 : 0);
    }
    bits.push(row);
  }
  glyphCache.set(ch, bits);
  return bits;
}

export function makeLibraries(sim) {
  const mcu = sim.mcu;
  const pinGpio = (n) => sim.profile(n.v ?? n).gpio;

  // ---------- Servo ----------
  class Servo {
    constructor() { this.gpio = null; this.angle = 90; this.min = 544; this.max = 2400; }
    attach(pin, min, max) {
      this.gpio = pinGpio(pin);
      if (min) this.min = min.v;
      if (max) this.max = max.v;
      this.apply();
      return 1;
    }
    detach() { if (this.gpio !== null) sim.setPinOut(this.gpio, (p) => { p.servo = null; }); this.gpio = null; }
    attached() { return this.gpio !== null ? 1 : 0; }
    write(a) {
      let v = a.v;
      if (v < 200) this.angle = Math.max(0, Math.min(180, v));
      else this.angle = ((Math.max(this.min, Math.min(this.max, v)) - this.min) / (this.max - this.min)) * 180;
      this.apply();
    }
    writeMicroseconds(us) { this.write({ v: Math.max(this.min, Math.min(this.max, us.v)) }); }
    read() { return Math.round(this.angle); }
    apply() {
      if (this.gpio === null) return;
      const us = this.min + (this.angle / 180) * (this.max - this.min);
      sim.setPinOut(this.gpio, (p) => { p.mode = 1; p.servo = { angle: this.angle, us, duty: us / 20000 }; });
    }
  }

  // ---------- PCA9685 16-channel servo / PWM driver (Adafruit_PWMServoDriver) ----------
  // Channel pulse widths (µs) are kept in sim.pca: robots and servos on the driver read them.
  class Adafruit_PWMServoDriver {
    constructor(addr = { v: 0x40 }) { this.addr = addr.v; this.freq = 50; sim.pca ||= new Map(); }
    begin() { return 1; }
    reset() { sim.pca.clear(); }
    setOscillatorFrequency() {}
    setPWMFreq(f) { this.freq = Math.max(24, Math.min(1526, f.v)); }
    setPWM(ch, on, off) { sim.pca.set(ch.v & 15, Math.max(0, ((off.v - on.v) / 4096) * (1e6 / this.freq))); }
    setPin(ch, val, invert) { const d = Math.max(0, Math.min(4095, val.v)) / 4095; sim.pca.set(ch.v & 15, (invert?.v ? 1 - d : d) * (1e6 / this.freq)); }
    writeMicroseconds(ch, us) { sim.pca.set(ch.v & 15, us.v); }
    getPWM(ch) { return Math.round(((sim.pca.get(ch.v & 15) || 0) / (1e6 / this.freq)) * 4096); }
    sleep() {}
    wakeup() {}
  }

  // ---------- AI vision camera (HUSKYLENS-class API): line tracking, colour recognition, object tracking ----------
  // Detection runs on the robot camera's picture in the Play area (sim/vision.ts).
  class HUSKYLENS {
    constructor() { this.algo = 3; this.results = []; this.i = 0; }
    begin() { return 1; }
    writeAlgorithm(a) { this.algo = a?.v ?? a; return 1; }
    request() {
      const img = grab(sim);
      if (this.algo === 3) { const a = lineArrow(img); this.results = a ? [{ ...a }] : []; }
      else this.results = colorBlocks(img).map((b) => ({ ...b, xOrigin: b.xCenter, yOrigin: b.yCenter, xTarget: b.xCenter, yTarget: b.yCenter }));
      this.i = 0;
      return 1;
    }
    requestBlocks() { return this.request(); }
    requestArrows() { return this.request(); }
    isLearned() { return 1; }
    available() { return this.results.length - this.i; }
    count() { return this.results.length; }
    countBlocks() { return this.results.length; }
    countArrows() { return this.results.length; }
    read() { return this.results[this.i++] || { ID: 0, xCenter: 0, yCenter: 0, width: 0, height: 0, xOrigin: 0, yOrigin: 0, xTarget: 0, yTarget: 0, command: 0 }; }
  }

  // ---------- LCD 16x2 (I2C backpack) ----------
  class LiquidCrystal_I2C {
    constructor(addr = { v: 0x27 }, cols = { v: 16 }, rows = { v: 2 }) {
      this.dev = { kind: 'lcd', addr: addr.v, cols: cols.v, rows: rows.v, lines: Array(rows.v).fill(''), cx: 0, cy: 0, backlight: false, on: false, cursor: false };
      sim.i2c.set(this.dev.addr, this.dev);
    }
    init() { this.dev.on = true; this.clear(); }
    begin() { this.init(); }
    backlight() { this.dev.backlight = true; }
    noBacklight() { this.dev.backlight = false; }
    display() { this.dev.on = true; }
    noDisplay() { this.dev.on = false; }
    clear() { this.dev.lines = Array(this.dev.rows).fill(' '.repeat(this.dev.cols)); this.dev.cx = this.dev.cy = 0; }
    home() { this.dev.cx = this.dev.cy = 0; }
    setCursor(c, r) { this.dev.cx = c.v; this.dev.cy = Math.min(this.dev.rows - 1, r.v); }
    cursor() { this.dev.cursor = true; } noCursor() { this.dev.cursor = false; }
    blink() {} noBlink() {}
    print(x) {
      const s = text(x);
      const d = this.dev;
      if (!d.lines[d.cy]) d.lines[d.cy] = ' '.repeat(d.cols);
      let line = d.lines[d.cy].padEnd(40, ' ');
      for (const ch of s) {
        if (d.cx < 40) line = line.slice(0, d.cx) + ch + line.slice(d.cx + 1);
        d.cx++;
      }
      d.lines[d.cy] = line;
      return s.length;
    }
    write(x) { return this.print({ v: typeof x.v === 'number' ? String.fromCharCode(x.v) : x.v, t: 's' }); }
  }

  // ---------- Parallel HD44780 LCD (LiquidCrystal) ----------
  // Constructors: (rs, en, d4..d7), (rs, rw, en, d4..d7), (rs, en, d0..d7), (rs, rw, en, d0..d7).
  // The display part finds this device through the board pin wired to its RS input.
  class LiquidCrystal extends LiquidCrystal_I2C {
    constructor(...pins) {
      super({ v: -1 }, { v: 16 }, { v: 2 });
      sim.i2c.delete(-1);
      this.dev.kind = 'lcdp';
      this.dev.gpio = pinGpio(pins[0]);
      this.dev.backlight = true;
      sim.devices.set(`lcdp:${this.dev.gpio}`, this.dev);
    }
    begin(cols = { v: 16 }, rows = { v: 2 }) {
      this.dev.cols = cols.v; this.dev.rows = rows.v;
      this.dev.on = true;
      this.clear();
    }
    init() { this.begin({ v: this.dev.cols }, { v: this.dev.rows }); }
  }

  // ---------- OLED 128x64 (SSD1306 + Adafruit GFX subset) ----------
  class Adafruit_SSD1306 {
    constructor(w = { v: 128 }, h = { v: 64 }) {
      this.w = w.v; this.h = h.v;
      this.buf = new Uint8Array(this.w * this.h);
      this.dev = { kind: 'oled', addr: 0x3c, w: this.w, h: this.h, frame: new Uint8Array(this.w * this.h), on: false, invert: false, version: 0 };
      this.cx = 0; this.cy = 0; this.size = 1; this.color = 1; this.bg = null; this.wrap = true;
    }
    begin(vcc, addr) { if (addr) this.dev.addr = addr.v; sim.i2c.set(this.dev.addr, this.dev); this.dev.on = true; return 1; }
    clearDisplay() { this.buf.fill(0); }
    display() { this.dev.frame = this.buf.slice(); this.dev.version++; }
    invertDisplay(i) { this.dev.invert = !!i.v; this.dev.version++; }
    dim() {}
    width() { return this.w; } height() { return this.h; }
    setRotation() {}
    setTextSize(s) { this.size = Math.max(1, s.v | 0); }
    setTextColor(c, b) { this.color = c.v; this.bg = b ? b.v : null; }
    setTextWrap(w) { this.wrap = !!w.v; }
    setCursor(x, y) { this.cx = x.v; this.cy = y.v; }
    getCursorX() { return this.cx; } getCursorY() { return this.cy; }
    px(x, y, c) {
      x |= 0; y |= 0;
      if (x < 0 || y < 0 || x >= this.w || y >= this.h) return;
      const i = y * this.w + x;
      this.buf[i] = c === 2 ? this.buf[i] ^ 1 : c ? 1 : 0;
    }
    drawPixel(x, y, c) { this.px(x.v, y.v, c.v); }
    drawLine(x0, y0, x1, y1, c) { this.line(x0.v, y0.v, x1.v, y1.v, c.v); }
    line(x0, y0, x1, y1, c) {
      const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0), sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
      let err = dx + dy;
      for (let n = 0; n < 1000; n++) {
        this.px(x0, y0, c);
        if (x0 === x1 && y0 === y1) break;
        const e2 = 2 * err;
        if (e2 >= dy) { err += dy; x0 += sx; }
        if (e2 <= dx) { err += dx; y0 += sy; }
      }
    }
    drawFastHLine(x, y, w, c) { this.line(x.v, y.v, x.v + w.v - 1, y.v, c.v); }
    drawFastVLine(x, y, h, c) { this.line(x.v, y.v, x.v, y.v + h.v - 1, c.v); }
    drawRect(x, y, w, h, c) { const [X, Y, W, H, C] = [x.v, y.v, w.v, h.v, c.v]; this.line(X, Y, X + W - 1, Y, C); this.line(X, Y + H - 1, X + W - 1, Y + H - 1, C); this.line(X, Y, X, Y + H - 1, C); this.line(X + W - 1, Y, X + W - 1, Y + H - 1, C); }
    fillRect(x, y, w, h, c) { for (let j = 0; j < h.v; j++) for (let i = 0; i < w.v; i++) this.px(x.v + i, y.v + j, c.v); }
    fillScreen(c) { this.buf.fill(c.v ? 1 : 0); }
    drawRoundRect(x, y, w, h, r, c) { this.drawRect(x, y, w, h, c); }
    fillRoundRect(x, y, w, h, r, c) { this.fillRect(x, y, w, h, c); }
    circle(x0, y0, r, c, fill) {
      for (let y = -r; y <= r; y++) for (let x = -r; x <= r; x++) {
        const d = x * x + y * y;
        if (fill ? d <= r * r + r : Math.abs(Math.sqrt(d) - r) < 0.5) this.px(x0 + x, y0 + y, c);
      }
    }
    drawCircle(x, y, r, c) { this.circle(x.v, y.v, r.v, c.v, false); }
    fillCircle(x, y, r, c) { this.circle(x.v, y.v, r.v, c.v, true); }
    drawTriangle(x0, y0, x1, y1, x2, y2, c) { this.line(x0.v, y0.v, x1.v, y1.v, c.v); this.line(x1.v, y1.v, x2.v, y2.v, c.v); this.line(x2.v, y2.v, x0.v, y0.v, c.v); }
    drawChar(ch) {
      if (ch === '\n') { this.cx = 0; this.cy += 8 * this.size; return; }
      if (ch === '\r') return;
      if (this.wrap && this.cx + 6 * this.size > this.w) { this.cx = 0; this.cy += 8 * this.size; }
      const g = glyph(ch);
      const s = this.size;
      for (let y = 0; y < 8; y++) for (let x = 0; x < 6; x++) {
        const on = y < 7 && x < 5 && g[y][x];
        if (on) for (let a = 0; a < s; a++) for (let b = 0; b < s; b++) this.px(this.cx + x * s + a, this.cy + y * s + b, this.color);
        else if (this.bg !== null) for (let a = 0; a < s; a++) for (let b = 0; b < s; b++) this.px(this.cx + x * s + a, this.cy + y * s + b, this.bg);
      }
      this.cx += 6 * s;
    }
    print(x) { for (const ch of text(x)) this.drawChar(ch); }
    println(x) { this.print(x); this.drawChar('\n'); }
    write(x) { this.drawChar(typeof x.v === 'number' ? String.fromCharCode(x.v) : x.v); }
  }

  // ---------- DHT11 / DHT22 ----------
  class DHT {
    constructor(pin, type = { v: 11 }) { this.pinN = pin.v; this.type = type.v; }
    begin() {}
    sensor() {
      const gpio = sim.profile(this.pinN).gpio;
      const net = sim.topo().gpioNet.get(gpio);
      for (const p of Object.values(sim.store.state.parts)) {
        // DHT11 / DHT22 parts, and the KY-015 board (pins S, +, −).
        const pins = p.type === 'ky-015' ? ['S', '+', '-'] : p.type === 'dht11' || p.type === 'dht22' ? ['DATA', 'VCC', 'GND'] : null;
        if (!pins) continue;
        const n = (pin) => sim.world.netlist.netOf.get(nodeKey(p.id, pin));
        if (n(pins[0]) !== net) continue;
        const v = sim.netVoltage(n(pins[1])) - sim.netVoltage(n(pins[2]));
        if (v < 2.8) return null;   // unpowered sensor does not answer
        return p.props;
      }
      return null;
    }
    readTemperature(f) {
      const s = this.sensor();
      if (!s) return NaN;
      const c = this.type === 11 ? Math.round(s.temperature) : Math.round(s.temperature * 10) / 10;
      return f?.v ? c * 1.8 + 32 : c;
    }
    readHumidity() {
      const s = this.sensor();
      if (!s) return NaN;
      return this.type === 11 ? Math.round(s.humidity) : Math.round(s.humidity * 10) / 10;
    }
    computeHeatIndex(t, h, f) { const T = f?.v === 0 ? t.v * 1.8 + 32 : t.v; const hi = 0.5 * (T + 61 + (T - 68) * 1.2 + h.v * 0.094); return f?.v === 0 ? (hi - 32) / 1.8 : hi; }
  }

  // ---------- Stepper (4-wire, Arduino Stepper library) ----------
  class Stepper {
    constructor(steps, p1, p2, p3, p4) {
      this.steps = steps.v; this.pins = [p1, p2, p3, p4].filter((p) => p && p.v !== undefined).map((p) => pinGpio(p));
      this.delayMs = 10; this.n = 0;
      for (const g of this.pins) sim.setPinOut(g, (p) => { p.mode = 1; });
    }
    setSpeed(rpm) { this.delayMs = 60000 / (this.steps * Math.max(0.01, rpm.v)); }
    *step(n) {
      const count = Math.abs(n.v), dir = Math.sign(n.v);
      const seq = [[1, 0, 1, 0], [0, 1, 1, 0], [0, 1, 0, 1], [1, 0, 0, 1]];
      for (let i = 0; i < count; i++) {
        this.n = (this.n + dir + 4) % 4;
        const pat = seq[this.n];
        this.pins.forEach((g, k) => sim.setPinOut(g, (p) => { p.mode = 1; p.out = pat[k]; p.pwm = null; }));
        yield { delay: this.delayMs };
      }
    }
  }

  // ---------- TM1637 4-digit display ----------
  const DIGITS = [0x3f, 0x06, 0x5b, 0x4f, 0x66, 0x6d, 0x7d, 0x07, 0x7f, 0x6f, 0x77, 0x7c, 0x39, 0x5e, 0x79, 0x71];
  class TM1637Display {
    constructor(clk, dio) {
      this.dev = { kind: 'tm1637', gpio: pinGpio(clk), segs: [0, 0, 0, 0], on: true, brightness: 7 };
      sim.devices.set(`tm1637:${this.dev.gpio}`, this.dev);
    }
    setBrightness(b, on) { this.dev.brightness = b.v; this.dev.on = on ? !!on.v : true; }
    clear() { this.dev.segs = [0, 0, 0, 0]; }
    encodeDigit(d) { return DIGITS[d.v & 15]; }
    setSegments(arr, len, pos) {
      const data = arr.v?.value || arr.v || [];
      const n = len ? len.v : data.length, p = pos ? pos.v : 0;
      for (let i = 0; i < n && p + i < 4; i++) this.dev.segs[p + i] = data[i] & 0xff;
    }
    showNumberDec(num, lz, len, pos) { this.showNumberDecEx(num, { v: 0 }, lz, len, pos); }
    showNumberDecEx(num, dots, lz, len, pos) {
      const n = Math.trunc(num.v), length = len ? len.v : 4, p = pos ? pos.v : 0;
      const neg = n < 0;
      let s = String(Math.abs(n));
      if (lz?.v) s = s.padStart(length - (neg ? 1 : 0), '0');
      if (neg) s = `-${s}`;
      s = s.slice(-length).padStart(length, ' ');
      for (let i = 0; i < length && p + i < 4; i++) {
        const ch = s[i];
        let seg = ch === '-' ? 0x40 : ch === ' ' ? 0 : DIGITS[Number(ch)];
        if (dots?.v & (0x80 >> i)) seg |= 0x80;
        this.dev.segs[p + i] = seg;
      }
    }
  }

  // ---------- MAX7219 (LedControl) ----------
  class LedControl {
    constructor(din, clk, cs, n = { v: 1 }) {
      this.dev = { kind: 'max7219', gpio: pinGpio(din), rows: Array(8).fill(0), shutdown: true, count: n.v };
      sim.devices.set(`max7219:${this.dev.gpio}`, this.dev);
    }
    getDeviceCount() { return this.dev.count; }
    shutdown(addr, b) { if (addr.v === 0) this.dev.shutdown = !!b.v; }
    setIntensity() {}
    setScanLimit() {}
    clearDisplay(addr) { if (addr.v === 0) this.dev.rows = Array(8).fill(0); }
    setLed(addr, row, col, state) {
      if (addr.v !== 0) return;
      const bit = 0x80 >> (col.v & 7);
      this.dev.rows[row.v & 7] = state.v ? this.dev.rows[row.v & 7] | bit : this.dev.rows[row.v & 7] & ~bit;
    }
    setRow(addr, row, value) { if (addr.v === 0) this.dev.rows[row.v & 7] = value.v & 0xff; }
    setColumn(addr, col, value) {
      if (addr.v !== 0) return;
      for (let r = 0; r < 8; r++) this.setLed(addr, { v: r }, col, { v: (value.v >> (7 - r)) & 1 });
    }
  }

  // ---------- NeoPixel (WS2812B) ----------
  class Adafruit_NeoPixel {
    constructor(n = { v: 8 }, pin = { v: 6 }) {
      this.n = n.v;
      this.buf = Array(this.n).fill(0);
      this.bright = 255;
      this.dev = { kind: 'neopixel', gpio: pinGpio(pin), shown: Array(this.n).fill(0), version: 0 };
      sim.devices.set(`neopixel:${this.dev.gpio}`, this.dev);
    }
    begin() { sim.setPinOut(this.dev.gpio, (p) => { p.mode = 1; }); }
    show() { const k = this.bright / 255; this.dev.shown = this.buf.map((c) => scaleColor(c, k)); this.dev.version++; }
    setPixelColor(i, r, g, b) {
      if (i.v < 0 || i.v >= this.n) return;
      this.buf[i.v] = g === undefined ? r.v >>> 0 : ((r.v & 255) << 16) | ((g.v & 255) << 8) | (b.v & 255);
    }
    getPixelColor(i) { return this.buf[i.v] ?? 0; }
    Color(r, g, b) { return ((r.v & 255) << 16) | ((g.v & 255) << 8) | (b.v & 255); }
    ColorHSV(h, s = { v: 255 }, v = { v: 255 }) { return hsv(h.v, s.v, v.v); }
    fill(c = { v: 0 }, first = { v: 0 }, count = { v: 0 }) { const end = count.v ? first.v + count.v : this.n; for (let i = first.v; i < Math.min(end, this.n); i++) this.buf[i] = c.v; }
    clear() { this.buf.fill(0); }
    setBrightness(b) { this.bright = b.v & 255; }
    numPixels() { return this.n; }
  }

  // ---------- I2C / 1-Wire sensors: answer only when the part is powered and wired to the right pins ----------
  const net = (p, pin) => sim.world.netlist.netOf.get(nodeKey(p.id, pin));
  const powered = (p, vcc = 'VCC', gnd = 'GND') => sim.netVoltage(net(p, vcc)) - sim.netVoltage(net(p, gnd)) > 2.5;
  // A module wired to the board's I2C pins, or one built into a prebuilt robot (sim.virtualI2c: the drone's IMU / barometer).
  const i2cPart = (type) => Object.values(sim.store.state.parts).find((p) => p.type === type && mcu?.i2c
    && wiredTo(sim, p.id, 'SDA', mcu.i2c.sda) && wiredTo(sim, p.id, 'SCL', mcu.i2c.scl) && powered(p)) || sim.virtualI2c?.get(type) || null;

  class Adafruit_BMP280 {
    begin() { this.ok = !!i2cPart('bmp280'); return this.ok ? 1 : 0; }
    setSampling() {}
    part() { return i2cPart('bmp280'); }
    readTemperature() { const p = this.part(); return p ? Math.round(p.props.celsius * 100) / 100 : NaN; }
    readPressure() { const p = this.part(); return p ? p.props.hpa * 100 : NaN; }
    readAltitude(sea = { v: 1013.25 }) { const p = this.part(); return p ? 44330 * (1 - Math.pow(p.props.hpa / sea.v, 0.1903)) : NaN; }
  }
  class BH1750 {
    begin() { return i2cPart('bh1750') ? 1 : 0; }
    configure() { return 1; }
    readLightLevel() { const p = i2cPart('bh1750'); return p ? Math.round(p.props.lux * 10) / 10 : -1; }
  }
  class OneWire {
    constructor(pin) { this.pinN = pin.v; }
  }
  class DallasTemperature {
    constructor(ow) { this.ow = ow?.v; }
    begin() {}
    setResolution() {}
    requestTemperatures() {}
    sensors() {
      const gpio = sim.profile(this.ow?.pinN ?? -1).gpio;
      const bus = sim.topo().gpioNet.get(gpio);
      return Object.values(sim.store.state.parts).filter((p) => (p.type === 'ds18b20' && net(p, 'DQ') === bus && powered(p, 'VDD', 'GND')) || (p.type === 'ds18b20-probe' && net(p, 'DQ') === bus && powered(p, 'VCC', 'GND')) || (p.type === 'ky-001' && net(p, 'S') === bus && powered(p, '+', '-')));
    }
    getDeviceCount() { return this.sensors().length; }
    getTempCByIndex(i) { const p = this.sensors()[i?.v ?? 0]; return p ? Math.round(p.props.celsius * 16) / 16 : -127; }
    getTempFByIndex(i) { const c = this.getTempCByIndex(i); return c === -127 ? -196.6 : c * 1.8 + 32; }
  }

  // ---------- RTClib: RTC_DS3231 / RTC_DS1307 / DateTime ----------
  class DateTime {
    constructor(a, b, c, d, e, f) {
      if (a === undefined) this.d = new Date(Date.UTC(2000, 0, 1));
      else if (a instanceof Date) this.d = a;
      else if (a.v instanceof DateTime) this.d = a.v.d;
      else if (typeof a.v === 'string') {
        // DateTime(F(__DATE__), F(__TIME__)) -> "Oct 25 2026", "12:34:56"
        const t = new Date(`${a.v} ${b?.v ?? '00:00:00'} UTC`);
        this.d = Number.isNaN(t.getTime()) ? new Date() : t;
      } else if (b === undefined) this.d = new Date(a.v * 1000);
      else this.d = new Date(Date.UTC(a.v, (b?.v ?? 1) - 1, c?.v ?? 1, d?.v ?? 0, e?.v ?? 0, f?.v ?? 0));
    }
    year() { return this.d.getUTCFullYear(); }
    month() { return this.d.getUTCMonth() + 1; }
    day() { return this.d.getUTCDate(); }
    hour() { return this.d.getUTCHours(); }
    minute() { return this.d.getUTCMinutes(); }
    second() { return this.d.getUTCSeconds(); }
    dayOfTheWeek() { return this.d.getUTCDay(); }
    unixtime() { return Math.floor(this.d.getTime() / 1000); }
    timestamp() { return this.d.toISOString().slice(0, 19); }
    isValid() { return 1; }
  }
  const localNow = (offsetMin = 0) => {
    const n = new Date(Date.now() + offsetMin * 60000);
    return new Date(Date.UTC(n.getFullYear(), n.getMonth(), n.getDate(), n.getHours(), n.getMinutes(), n.getSeconds()));
  };
  class RTC {
    constructor(type) { this.type = type; this.adjustBy = 0; this.t0 = sim.t; }
    part() { return i2cPart(this.type); }
    begin() { return this.part() ? 1 : 0; }
    isrunning() { return this.part() ? 1 : 0; }
    lostPower() { return 0; }
    base() { return localNow(this.part()?.props.offsetMin || 0).getTime(); }
    adjust(dt) { const d = dt?.v?.d; if (d) this.adjustBy = d.getTime() - this.base(); }
    now() {
      if (!this.part()) return new DateTime(new Date(Date.UTC(2000, 0, 1)));
      return new DateTime(new Date(this.base() + this.adjustBy));
    }
    getTemperature() { return 25.25; }
  }

  // ---------- HX711 load cell amplifier ----------
  class HX711 {
    constructor() { this.dt = null; this.scale = 1; this.offset = 0; }
    begin(dt) { this.dt = dt.v; }
    part() {
      if (this.dt === null) return null;
      const bus = sim.topo().gpioNet.get(sim.profile(this.dt).gpio);
      return Object.values(sim.store.state.parts).find((p) => p.type === 'hx711-loadcell' && net(p, 'DT') === bus && powered(p)) || null;
    }
    is_ready() { return this.part() ? 1 : 0; }
    wait_ready() {}
    read() { const p = this.part(); return p ? Math.round(8388 + p.props.grams * 420) : 0; }
    read_average() { return this.read(); }
    get_value() { return this.read() - this.offset; }
    get_units() { return (this.read() - this.offset) / this.scale; }
    set_scale(s = { v: 1 }) { this.scale = s.v || 1; }
    get_scale() { return this.scale; }
    tare() { this.offset = this.read(); }
    set_offset(o) { this.offset = o.v; }
    get_offset() { return this.offset; }
    power_up() {}
    power_down() {}
  }

  // ---------- MAX6675 thermocouple ----------
  class MAX6675 {
    constructor(sck, cs, so) { this.so = so?.v; }
    part() {
      const bus = sim.topo().gpioNet.get(sim.profile(this.so).gpio);
      return Object.values(sim.store.state.parts).find((p) => p.type === 'max6675' && net(p, 'SO') === bus && powered(p)) || null;
    }
    readCelsius() { const p = this.part(); return p ? Math.round(p.props.celsius * 4) / 4 : NaN; }
    readFahrenheit() { return this.readCelsius() * 1.8 + 32; }
  }

  // ---------- ADS1115 / ADS1015 ----------
  class Adafruit_ADS1115 {
    constructor() { this.gain = 0; }
    begin() { return i2cPart('ads1115') ? 1 : 0; }
    setGain(g) { this.gain = g.v; }
    fsr() { return [6.144, 4.096, 2.048, 1.024, 0.512, 0.256][this.gain] ?? 6.144; }
    readADC_SingleEnded(ch) {
      const p = i2cPart('ads1115');
      if (!p) return 0;
      const v = sim.netVoltage(net(p, `A${ch.v}`)) - sim.netVoltage(net(p, 'GND'));
      return Math.max(-32768, Math.min(32767, Math.round((v / this.fsr()) * 32767)));
    }
    readADC_Differential_0_1() {
      const p = i2cPart('ads1115');
      if (!p) return 0;
      return Math.round(((sim.netVoltage(net(p, 'A0')) - sim.netVoltage(net(p, 'A1'))) / this.fsr()) * 32767);
    }
    computeVolts(raw) { return (raw.v / 32767) * this.fsr(); }
  }

  // ---------- Adafruit_MPU6050 + sensors_event_t ----------
  // __floats: numeric fields are float in C++ (so 0 prints as 0.00).
  const floats = (o) => Object.defineProperty(o, '__floats', { value: true });
  class SensorsEvent { constructor() { this.acceleration = floats({ x: 0, y: 0, z: 0 }); this.gyro = floats({ x: 0, y: 0, z: 0 }); this.temperature = 0; floats(this); } }
  class Adafruit_MPU6050 {
    begin() { return i2cPart('mpu6050') ? 1 : 0; }
    setAccelerometerRange() {}
    setGyroRange() {}
    setFilterBandwidth() {}
    getEvent(a, g, t) {
      const p = i2cPart('mpu6050');
      const props = p?.props || { roll: 0, pitch: 0, gx: 0, gy: 0, gz: 0, celsius: 0 };
      const r = (props.roll * Math.PI) / 180, pi = (props.pitch * Math.PI) / 180;
      const G = 9.80665;
      if (a?.v?.acceleration) Object.assign(a.v.acceleration, { x: p ? -G * Math.sin(pi) : 0, y: p ? G * Math.sin(r) * Math.cos(pi) : 0, z: p ? G * Math.cos(r) * Math.cos(pi) : 0 });
      if (g?.v?.gyro) Object.assign(g.v.gyro, { x: ((props.gx || 0) * Math.PI) / 180, y: ((props.gy || 0) * Math.PI) / 180, z: ((props.gz || 0) * Math.PI) / 180 });
      if (t?.v && 'temperature' in t.v) t.v.temperature = p ? props.celsius : 0;
      return p ? 1 : 0;
    }
  }

  // ---------- Keypad library ----------
  const KEYPAD_KEYS = ['123A', '456B', '789C', '*0#D'];
  class Keypad {
    constructor(keymap, rowPins, colPins, rows, cols) {
      this.map = (keymap || []).map((row) => (row?.data ? row.data : row));
      this.rows = (rowPins || []).slice(0, rows || 4);
      this.cols = (colPins || []).slice(0, cols || 4);
      this.last = 0;
    }
    scan() {
      const topo = sim.topo();
      for (const p of Object.values(sim.store.state.parts)) {
        if (p.type !== 'keypad-4x4') continue;
        const input = sim.input(p.id);
        const key = input.pressed && input.key ? input.key : p.props.held;
        if (!key) continue;
        const r = KEYPAD_KEYS.findIndex((row) => row.includes(key)), c = KEYPAD_KEYS[r].indexOf(key);
        const rNet = net(p, `R${r + 1}`), cNet = net(p, `C${c + 1}`);
        const ri = this.rows.findIndex((pin) => topo.gpioNet.get(sim.profile(pin).gpio) === rNet);
        const ci = this.cols.findIndex((pin) => topo.gpioNet.get(sim.profile(pin).gpio) === cNet);
        if (ri >= 0 && ci >= 0) return this.map[ri]?.[ci] ?? 0;
      }
      return 0;
    }
    getKey() {
      const k = this.scan();
      const fresh = k && k !== this.last ? k : 0;
      this.last = k;
      return fresh;
    }
    waitForKey() { return this.scan(); }
    getState() { return this.scan() ? 2 : 0; }
    isPressed(ch) { return this.scan() === ch.v ? 1 : 0; }
    setDebounceTime() {}
    setHoldTime() {}
    addEventListener() {}
  }

  const sensorLibs = makeSensorLibs(sim, wiredTo);

  // ---------- MP3 players and FM radios: commands go to the player part, which plays the sound ----------
  const partOf = (types) => Object.values(sim.store.state.parts).find((p) => types.includes(p.type)) || null;
  const send = (types, cmd) => { const p = partOf(types); if (!p) return 0; (sim.partState(p.id).cmds ||= []).push(cmd); return 1; };
  const num = (x) => Number(x?.v ?? x ?? 0);
  // SoftwareSerial: a second serial port on any two pins. Modules talked to through it (DFPlayer, HC-05,
  // GPS …) are emulated at library level. Data sent to another board goes over the wires to its RX like a
  // hardware UART (sim/uart.ts).
  let softCount = 0;
  class SoftwareSerial {
    constructor(rx, tx) {
      this.rx = num(rx); this.tx = num(tx); this.rxBuf = [];
      const st = sim.stream?.(`soft${softCount++}:${this.rx}:${this.tx}`, { rx: this.rx, tx: this.tx });
      if (st) for (const [k, f] of Object.entries(st)) if (!['available', 'read', 'peek'].includes(k)) this[k] = f;
      this.port = st;
    }
    begin() {} end() {} listen() { return 1; } isListening() { return 1; } overflow() { return 0; } flush() {}
    print() { return 0; } println() { return 0; } write() { return 1; } printf() { return 0; }
    // Library-level modules (GPS) feed rxBuf; bytes from another board arrive in the port.
    available() { sensorLibs.gpsFeed(this, this.rx); return this.rxBuf.length + (this.port ? this.port.available() : 0); }
    read() { sensorLibs.gpsFeed(this, this.rx); return this.rxBuf.length ? this.rxBuf.shift() : this.port ? this.port.read() : -1; }
    peek() { return this.rxBuf.length ? this.rxBuf[0] : this.port ? this.port.peek() : -1; }
    readString() { const s = String.fromCharCode(...this.rxBuf); this.rxBuf = []; return s; }
  }
  class DFRobotDFPlayerMini {
    constructor() { this.track = 1; this.vol = 20; this.state = 0; }
    begin() { return partOf(['dfplayer-mini']) ? 1 : 0; }
    st() { const p = partOf(['dfplayer-mini']); return p ? sim.partState(p.id) : {}; }
    play(n) { this.track = Math.max(1, num(n) || 1); this.state = 1; send(['dfplayer-mini'], { play: this.track }); }
    playMp3Folder(n) { this.play(n); } playFolder(f, n) { this.play(n); } playLargeFolder(f, n) { this.play(n); } loop(n) { this.play(n); }
    next() { this.play(this.track + 1); } previous() { this.play(Math.max(1, this.track - 1)); }
    start() { this.play(this.track); } pause() { this.state = 2; send(['dfplayer-mini'], { stop: true }); } stop() { this.state = 0; send(['dfplayer-mini'], { stop: true }); }
    volume(v) { this.vol = Math.max(0, Math.min(30, num(v))); this.st().volume = this.vol; } volumeUp() { this.volume(this.vol + 1); } volumeDown() { this.volume(this.vol - 1); }
    EQ() {} outputDevice() {} setTimeOut() {} enableLoopAll() {} disableLoopAll() {} enableDAC() {} disableDAC() {} reset() {} sleep() {} enableLoop() {} disableLoop() {} randomAll() { this.play(1 + Math.floor(Math.random() * 4)); }
    readState() { return this.state; } readVolume() { return this.vol; } readCurrentFileNumber() { return this.track; } readFileCounts() { return 8; } readEQ() { return 0; }
    available() { return 0; } readType() { return 0; } read() { return 0; }
  }
  class MD_YX5300 {
    constructor() { this.track = 1; }
    begin() {} check() { return 0; } setSynchronous() {} setCallback() {}
    playTrack(n) { this.track = num(n); send(['yx5300'], { play: this.track }); return 1; }
    playNext() { return this.playTrack(this.track + 1); } playPrev() { return this.playTrack(Math.max(1, this.track - 1)); }
    playStart() { return this.playTrack(this.track); } playPause() { send(['yx5300'], { stop: true }); return 1; } playStop() { send(['yx5300'], { stop: true }); return 1; }
    playFolderTrack(f, n) { return this.playTrack(n); } playFolderRepeat(f) { return this.playTrack(1); } playTrackRepeat(n) { return this.playTrack(n); }
    volume(v) { const p = partOf(['yx5300']); if (p) sim.partState(p.id).volume = num(v); return 1; } volumeInc() { return 1; } volumeDec() { return 1; } volumeMax() { return 30; }
    queryStatus() { return 1; } sleep() { return 1; } wakeUp() { return 1; } reset() { return 1; }
  }
  class Wtv020sd16p {
    reset() {} playVoice(n) { send(['wtv020'], { play: num(n) + 1 }); } asyncPlayVoice(n) { this.playVoice(n); }
    stopVoice() { send(['wtv020'], { stop: true }); } pauseVoice() { this.stopVoice(); } mute() {} unmute() {}
  }
  class TEA5767Radio {
    constructor(types = ['tea5767']) { this.types = types; }
    st() { const p = partOf(this.types); return p ? sim.partState(p.id) : {}; }
    setFrequency(f) { let mhz = Number(f?.v ?? f); if (mhz > 1000) mhz /= 100; this.st().mhz = mhz; }
    init() { return 1; } begin() { return 1; } setMute(m) { this.st().mute = !!num(m); } setVolume() {} setMono() {} setBassBoost() {}
    setBandFrequency(band, f) { this.setFrequency(f); } getFrequency() { return Math.round((this.st().mhz ?? 98.3) * 100); }
    seekUp() { this.st().mhz = Math.min(108, (this.st().mhz ?? 87.5) + 0.1); } seekDown() { this.st().mhz = Math.max(87.5, (this.st().mhz ?? 108) - 0.1); }
  }

  // SPI bus: devices on it are emulated at library level, so the bus only needs to accept calls.
  const SPI = {
    begin() {}, end() {}, beginTransaction() {}, endTransaction() {}, setClockDivider() {}, setBitOrder() {}, setDataMode() {}, setFrequency() {},
    transfer() { return 0; }, transfer16() { return 0; }, usingInterrupt() {},
  };
  class SPISettings { constructor() {} }

  const Wire = {
    begin() {}, setClock() {}, beginTransmission() {}, write() { return 1; }, endTransmission() { return 0; },
    requestFrom() { return 0; }, available() { return 0; }, read() { return 0; },
  };

  const netLibs = makeNetLibs(sim);
  return {
    classes: {
      ...netLibs.classes,
      Servo: () => new Servo(),
      HUSKYLENS: () => new HUSKYLENS(),
      HUSKYLENSResult: () => ({ ID: 0, xCenter: 0, yCenter: 0, width: 0, height: 0, xOrigin: 0, yOrigin: 0, xTarget: 0, yTarget: 0, command: 0 }),
      Adafruit_PWMServoDriver: (...a) => new Adafruit_PWMServoDriver(...a.map((v) => ({ v }))),
      ...sensorLibs.classes,
      SPISettings: () => new SPISettings(),
      DFRobotDFPlayerMini: () => new DFRobotDFPlayerMini(),
      SoftwareSerial: (...a) => new SoftwareSerial(...a),
      MD_YX5300: () => new MD_YX5300(),
      Wtv020sd16p: () => new Wtv020sd16p(),
      TEA5767Radio: () => new TEA5767Radio(['tea5767']),
      RDA5807M: () => new TEA5767Radio(['rda5807']),
      RDA5807: () => new TEA5767Radio(['rda5807']),
      LiquidCrystal_I2C: (...a) => new LiquidCrystal_I2C(...a.map((v) => ({ v }))),
      LiquidCrystal: (...a) => new LiquidCrystal(...a.map((v) => ({ v }))),
      Adafruit_SSD1306: (...a) => new Adafruit_SSD1306(...a.map((v) => ({ v }))),
      DHT: (...a) => new DHT(...a.map((v) => ({ v }))),
      Stepper: (...a) => new Stepper(...a.map((v) => ({ v }))),
      TM1637Display: (...a) => new TM1637Display(...a.map((v) => ({ v }))),
      LedControl: (...a) => new LedControl(...a.map((v) => ({ v }))),
      Adafruit_NeoPixel: (...a) => new Adafruit_NeoPixel(...a.map((v) => ({ v }))),
      Adafruit_BMP280: () => new Adafruit_BMP280(),
      RTC_DS3231: () => new RTC('rtc-ds3231'),
      RTC_DS1307: () => new RTC('rtc-ds1307'),
      DateTime: (...a) => new DateTime(...a.map((v) => (v instanceof Date ? v : { v }))),
      HX711: () => new HX711(),
      MAX6675: (...a) => new MAX6675(...a.map((v) => ({ v }))),
      Adafruit_ADS1115: () => new Adafruit_ADS1115(),
      Adafruit_ADS1015: () => new Adafruit_ADS1115(),
      Adafruit_MPU6050: () => new Adafruit_MPU6050(),
      sensors_event_t: () => new SensorsEvent(),
      Keypad: (...a) => new Keypad(...a),
      BH1750: () => new BH1750(),
      OneWire: (...a) => new OneWire(...a.map((v) => ({ v }))),
      DallasTemperature: (...a) => new DallasTemperature(...a.map((v) => ({ v }))),
    },
    objects: { Wire, SPI, ...netLibs.objects },
    extraFns: sensorLibs.extraFns,
    libFns: netLibs.libFns,
    constants: {
      ...netLibs.constants,
      SSD1306_SWITCHCAPVCC: 2, SSD1306_EXTERNALVCC: 1, SSD1306_WHITE: 1, SSD1306_BLACK: 0, SSD1306_INVERSE: 2,
      WHITE: 1, BLACK: 0, INVERSE: 2, DHT11: 11, DHT22: 22, DHT21: 21, AM2301: 21,
      GAIN_TWOTHIRDS: 0, GAIN_ONE: 1, GAIN_TWO: 2, GAIN_FOUR: 3, GAIN_EIGHT: 4, GAIN_SIXTEEN: 5, NO_KEY: 0,
      ALGORITHM_FACE_RECOGNITION: 0, ALGORITHM_OBJECT_TRACKING: 1, ALGORITHM_OBJECT_RECOGNITION: 2, ALGORITHM_LINE_TRACKING: 3, ALGORITHM_COLOR_RECOGNITION: 4, ALGORITHM_TAG_RECOGNITION: 5, COMMAND_RETURN_BLOCK: 0x2a, COMMAND_RETURN_ARROW: 0x2b,
      MPU6050_RANGE_2_G: 0, MPU6050_RANGE_4_G: 1, MPU6050_RANGE_8_G: 2, MPU6050_RANGE_16_G: 3, MPU6050_RANGE_250_DEG: 0, MPU6050_RANGE_500_DEG: 1, MPU6050_BAND_21_HZ: 4,
      ...sensorLibs.constants,
      SPI_MODE0: 0, SPI_MODE1: 1, SPI_MODE2: 2, SPI_MODE3: 3, MSBFIRST: 1, LSBFIRST: 0, SPI_CLOCK_DIV2: 4, SPI_CLOCK_DIV4: 0, SPI_CLOCK_DIV8: 5, SPI_CLOCK_DIV16: 1,
      NEO_GRB: 0x52, NEO_RGB: 0x06, NEO_RGBW: 0x1b, NEO_GRBW: 0xd2, NEO_KHZ800: 0, NEO_KHZ400: 0x100,
    },
    mcu,
  };
}

function scaleColor(c, k) {
  return ((Math.round(((c >> 16) & 255) * k) << 16) | (Math.round(((c >> 8) & 255) * k) << 8) | Math.round((c & 255) * k)) >>> 0;
}

function hsv(h, s, v) {
  const H = ((h % 65536) / 65536) * 6, S = s / 255, V = v / 255;
  const i = Math.floor(H), f = H - i, p = V * (1 - S), q = V * (1 - S * f), t = V * (1 - S * (1 - f));
  const [r, g, b] = [[V, t, p], [q, V, p], [p, V, t], [p, q, V], [t, p, V], [V, p, q]][i % 6];
  return (Math.round(r * 255) << 16) | (Math.round(g * 255) << 8) | Math.round(b * 255);
}

/** Is a part's pin on the same net as the active board's named pin (e.g. SDA)? */
export function wiredTo(sim, partId, pin, boardPinNet) {
  const board = sim.board();
  if (!board) return false;
  const def = partDef(board.type);
  const prof = def.mcu.byNet.get(boardPinNet);
  const net = prof ? sim.topo().gpioNet.get(prof.gpio) : null;
  return net != null && sim.world.netlist.netOf.get(nodeKey(partId, pin)) === net;
}
