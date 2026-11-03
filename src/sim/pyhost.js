// Hardware modules for Python programs: MicroPython (machine, time/utime, dht, neopixel, ssd1306, i2c_lcd, …)
// on the Pico / ESP boards, and RPi.GPIO + gpiozero on the Raspberry Pi. Everything goes through the same board
// API as Arduino code (sim.host()), so the circuit behaves identically whichever language drives it.
import { makeRclpy } from './ros/rclpy.js';
import { makePyNet } from './pynet.js';
import { CodeError } from '../lang/lexer.js';
import { PyTuple, PyFloat, fl, nv, str, repr, truthy, builtin, EventLoop, AsyncSleep, Gather, Task, EXC } from '../lang/python.js';
import { uartPins } from './uart.ts';
import { makeLibraries } from './libs.js';
import * as V from './vision.ts';
import { partDef } from '../parts/registry.ts';
import { nodeKey } from '../circuit/netlist.ts';

const W = (x) => ({ v: typeof x === 'string' ? x : nv(x), t: typeof x === 'string' ? 's' : x instanceof PyFloat ? 'f' : 'i' });
const tup = (arr) => { const t = new PyTuple(); t.push(...arr); return t; };
const num = (x, d = 0) => (x === undefined || x === null ? d : nv(x));
const kw = (kwargs, name, pos, d) => (kwargs?.has(name) ? kwargs.get(name) : pos !== undefined ? pos : d);

/** Mark a JS factory as a Python class (callable, with class attributes). */
function pyClass(name, factory, attrs = {}) {
  const f = builtin(name, (...a) => {
    const obj = factory(...a);
    if (obj && typeof obj === 'object' && !obj.__type) obj.__type = name;   // shown in error messages
    return obj;
  });
  f.pyClass = true;
  Object.assign(f, attrs);
  return f;
}

/** Raspberry Pi 40-pin header: physical pin -> BCM GPIO (for GPIO.setmode(GPIO.BOARD)). */
export const PI_BOARD_TO_BCM = { 3: 2, 5: 3, 7: 4, 8: 14, 10: 15, 11: 17, 12: 18, 13: 27, 15: 22, 16: 23, 18: 24, 19: 10, 21: 9, 22: 25, 23: 11, 24: 8, 26: 7, 27: 0, 28: 1, 29: 5, 31: 6, 32: 12, 33: 13, 35: 19, 36: 16, 37: 26, 38: 20, 40: 21 };

export function makePythonHost(sim) {
  const host = sim.host();
  const mcu = sim.mcu;
  const libs = makeLibraries(sim);
  let interp = null;
  const tasks = [];            // background work: { due, run: function*() , period? }
  const watchers = [];         // pin edge watchers: { gpio, last, fn: function*(level) }
  let pinMode = 'BCM';         // RPi.GPIO numbering

  const gpioOf = (id, line) => {
    if (typeof id === 'string') {
      const s = id.toUpperCase();
      if (s === 'LED' || s === 'WL_GPIO0') {
        if (mcu.ledBuiltin === null || mcu.ledBuiltin === undefined) throw new CodeError(`The ${mcu.name} has no LED you can control from code`, line, 1, 'ValueError');
        return mcu.ledBuiltin;
      }
      const named = mcu.byNet.get(s);   // board pin names: 'X1' (pyboard), 'P0' (micro:bit), 'PA5' (STM32)
      if (named && !/^\d+$/.test(s)) return named.gpio;
      const m = s.match(/^(?:GP|GPIO|D)?(\d+)$/);
      if (m) return +m[1];
      throw new CodeError(`Pin(${JSON.stringify(id)}) does not exist on the ${mcu.name}`, line, 1, 'ValueError');
    }
    if (id && typeof id === 'object' && id.gpio !== undefined) return id.gpio;
    return Math.trunc(nv(id));
  };
  const check = (g, line) => sim.profile(g, line).gpio;
  const level = (g) => host.digitalRead(g);
  const write = (g, v) => host.digitalWrite(g, v ? 1 : 0);
  const setPwm = (g, duty, freq) => {
    // duty 0..1 at freq Hz. Servo-style 50 Hz pulses drive a servo horn; audible frequencies sound on a passive buzzer.
    sim.setPinOut(g, (p) => {
      p.mode = 1;
      p.tone = null;
      p.pwmFreq = freq;
      const us = (duty / freq) * 1e6;
      if (freq <= 400 && us >= 400 && us <= 2700 && duty > 0) {
        p.pwm = null;
        p.servo = { angle: Math.max(0, Math.min(180, ((us - 500) / 2000) * 180)), us, duty };
        return;
      }
      p.servo = null;
      if (duty <= 0) { p.out = 0; p.pwm = null; } else if (duty >= 1) { p.out = 1; p.pwm = null; } else p.pwm = duty * 255;
    });
  };
  const sleepMs = function* (ms) {
    const end = sim.t + Math.max(0, ms);
    do {
      const poll = watchers.length ? 2 : Infinity;
      const due = tasks.length ? Math.min(...tasks.map((t) => t.due)) : Infinity;
      const step = Math.min(end - sim.t, poll, Math.max(0, due - sim.t));
      if (step > 0) yield { delay: step };
      yield* service();
    } while (sim.t < end - 1e-9);
  };
  /** Run due background tasks and edge callbacks. */
  function* service() {
    for (const w of watchers) {
      const now = level(w.gpio);
      if (now !== w.last) { const was = w.last; w.last = now; yield* w.fn(now, was); }
    }
    for (const t of [...tasks]) {
      if (t.due > sim.t + 1e-9) continue;
      if (t.period) t.due += t.period; else tasks.splice(tasks.indexOf(t), 1);
      yield* t.run();
    }
  }
  const call = function* (fn, args = []) { if (fn !== null && fn !== undefined) yield* interp.call(fn, args); };
  const oserror = (msg) => { const e = new CodeError(msg, interp?.line || 1, 1, 'OSError'); throw e; };

  // ---------------------------------------------------------------- time / utime
  const t0 = () => sim.t;
  const time = {
    sleep: function* ([s]) { yield* sleepMs(num(s) * 1000); },
    sleep_ms: function* ([ms]) { yield* sleepMs(num(ms)); },
    sleep_us: function* ([us]) { yield* sleepMs(num(us) / 1000); },
    ticks_ms: () => Math.floor(t0()),
    ticks_us: () => Math.floor(t0() * 1000),
    ticks_cpu: () => Math.floor(t0() * 1000),
    ticks_diff: ([a, b]) => nv(a) - nv(b),
    ticks_add: ([a, b]) => nv(a) + nv(b),
    time: () => fl(pyNet?.clock() ?? (mcu.id === 'bcm2711' ? (sim.net.epoch + sim.t) / 1000 : 1700000000 + t0() / 1000)),
    time_ns: () => Math.floor(t0() * 1e6),
    monotonic: () => fl(t0() / 1000),
    perf_counter: () => fl(t0() / 1000),
    localtime: () => tup([2024, 1, 1, 0, 0, Math.floor(t0() / 1000) % 60, 0, 1]),
  };

  // ---------------------------------------------------------------- machine
  const PIN = { IN: 0, OUT: 1, OPEN_DRAIN: 2, PULL_UP: 1, PULL_DOWN: 2, IRQ_FALLING: 4, IRQ_RISING: 8, ALT: 3 };
  const makePin = (args, kwargs, line) => {
    const gpio = check(gpioOf(args[0], line), line);
    const pin = {
      gpio,
      init(a, k) { const mode = kw(k, 'mode', a[0], -1), pull = kw(k, 'pull', a[1], -1), value = kw(k, 'value', a[2], null); setup(nv(mode), nv(pull), value); return null; },
      value([v]) { if (v === undefined) return level(gpio); write(gpio, truthy(v)); return null; },
      on() { write(gpio, 1); return null; },
      off() { write(gpio, 0); return null; },
      high() { write(gpio, 1); return null; },
      low() { write(gpio, 0); return null; },
      toggle() { write(gpio, level(gpio) ? 0 : 1); return null; },
      irq(a, k) {
        const handler = kw(k, 'handler', a[0], null);
        const trigger = nv(kw(k, 'trigger', a[1], PIN.IRQ_FALLING | PIN.IRQ_RISING));
        const i = watchers.findIndex((w) => w.gpio === gpio && w.owner === pin);
        if (i >= 0) watchers.splice(i, 1);
        if (handler !== null) {
          watchers.push({ gpio, owner: pin, last: level(gpio), fn: function* (now) {
            if ((now && trigger & PIN.IRQ_RISING) || (!now && trigger & PIN.IRQ_FALLING)) yield* call(handler, [pin]);
          } });
        }
        return null;
      },
      __call__: ([v]) => (v === undefined ? level(gpio) : (write(gpio, truthy(v)), null)),
      __repr__: () => `Pin(GPIO${gpio})`,
    };
    const setup = (mode, pull, value) => {
      if (mode === PIN.OUT || mode === PIN.OPEN_DRAIN) {
        host.pinMode(gpio, 1, line);
        if (value !== null && value !== undefined) write(gpio, truthy(value));
      } else if (mode === PIN.IN) host.pinMode(gpio, pull === PIN.PULL_UP ? 2 : pull === PIN.PULL_DOWN ? 3 : 0, line);
    };
    setup(nv(kw(kwargs, 'mode', args[1], -1)), nv(kw(kwargs, 'pull', args[2], -1)), kw(kwargs, 'value', args[3], null));
    return pin;
  };
  const Pin = pyClass('Pin', makePin, PIN);

  const PWM = pyClass('PWM', (args, kwargs, line) => {
    const gpio = check(gpioOf(args[0], line), line);
    if (!sim.profile(gpio, line).pwm) sim.warnOnce(`pwm${gpio}`, `GPIO${gpio} has no PWM on the ${mcu.name}.`);
    let freq = num(kw(kwargs, 'freq', args[1], 1000)), duty = 0;
    const apply = () => setPwm(gpio, duty, freq);
    const p = {
      gpio,
      freq([f]) { if (f === undefined) return freq; freq = Math.max(1, nv(f)); apply(); return null; },
      duty_u16([d]) { if (d === undefined) return Math.round(duty * 65535); duty = Math.max(0, Math.min(1, nv(d) / 65535)); apply(); return null; },
      duty([d]) { if (d === undefined) return Math.round(duty * 1023); duty = Math.max(0, Math.min(1, nv(d) / 1023)); apply(); return null; },
      duty_ns([ns]) { if (ns === undefined) return Math.round((duty / freq) * 1e9); duty = Math.max(0, Math.min(1, (nv(ns) * freq) / 1e9)); apply(); return null; },
      init(a, k) { if (k.has('freq')) freq = nv(k.get('freq')); if (k.has('duty_u16')) duty = nv(k.get('duty_u16')) / 65535; apply(); return null; },
      deinit() { duty = 0; sim.setPinOut(gpio, (q) => { q.pwm = null; q.servo = null; q.out = 0; }); return null; },
      __repr__: () => `PWM(GPIO${gpio}, freq=${freq})`,
    };
    if (kwargs.has('duty_u16')) duty = nv(kwargs.get('duty_u16')) / 65535;
    if (kwargs.has('duty')) duty = nv(kwargs.get('duty')) / 1023;
    apply();
    return p;
  });

  const ADC = pyClass('ADC', (args, kwargs, line) => {
    let id = args[0];
    let gpio;
    if (typeof id === 'number' && mcu.id === 'rp2040' && id <= 4) gpio = id === 4 ? -1 : 26 + id;   // ADC(0..2) = GP26..GP28, ADC(4) = temperature sensor
    else if (typeof id === 'number' && mcu.id === 'esp8266' && id === 0) gpio = 17;
    else gpio = gpioOf(id, line);
    if (gpio !== -1 && !sim.profile(gpio, line).adc) throw new CodeError(`GPIO${gpio} cannot read analog values on the ${mcu.name}`, line, 1, 'ValueError');
    const raw = () => (gpio === -1 ? Math.round(((0.706 - (27 - 25) * 0.001721) / 3.3) * mcu.adcMax) : host.analogRead(gpio, line));
    const volts = () => (raw() / mcu.adcMax) * mcu.adcRef;
    return {
      gpio,
      read_u16: () => Math.round((raw() / mcu.adcMax) * 65535),
      read: () => (mcu.id === 'esp32' ? Math.round((volts() / 3.3) * 4095) : raw()),
      read_uv: () => Math.round(volts() * 1e6),
      atten() { return null; }, width() { return null; },
      __repr__: () => `ADC(GPIO${gpio})`,
    };
  }, { ATTN_0DB: 0, ATTN_2_5DB: 1, ATTN_6DB: 2, ATTN_11DB: 3, WIDTH_9BIT: 0, WIDTH_10BIT: 1, WIDTH_11BIT: 2, WIDTH_12BIT: 3 });

  /** I2C bus: scan() lists modules actually wired to this board's SDA/SCL and powered. */
  const I2C = pyClass('I2C', (args, kwargs) => {
    const sda = kwargs.get('sda'), scl = kwargs.get('scl');
    return {
      __i2c: true, sda, scl,
      scan: () => i2cScan(),
      writeto() { return 1; }, readfrom: () => '', writeto_mem() { return null; }, readfrom_mem: () => '',
      __repr__: () => 'I2C()',
    };
  });
  const i2cScan = () => {
    const out = [];
    const addr = { 'lcd1602-i2c': (p) => nv(p.props.address ?? 0x27), 'oled-ssd1306': () => 0x3c, 'mpu6050': () => 0x68, 'bmp280': () => 0x76, 'bh1750': () => 0x23, 'rtc-ds3231': () => 0x68, 'rtc-ds1307': () => 0x68, 'ads1115': () => 0x48, 'pcf8574': () => 0x20, 'lcd2004-i2c': () => 0x27 };
    for (const p of Object.values(sim.store.state.parts)) {
      const f = addr[p.type];
      if (!f) continue;
      const n = (pin) => sim.world.netlist.netOf.get(nodeKey(p.id, pin));
      const net = (g) => sim.topo().gpioNet.get(g);
      const sda = mcu.byNet.get(mcu.i2c?.sda)?.gpio, scl = mcu.byNet.get(mcu.i2c?.scl)?.gpio;
      if (n('SDA') === net(sda) && n('SCL') === net(scl) && sim.netVoltage(n('VCC')) - sim.netVoltage(n('GND')) > 2.5) out.push(f(p));
    }
    for (const t of sim.virtualI2c?.keys() || []) if (addr[t]) out.push(addr[t]({ props: {} }));
    return [...new Set(out)].sort((a, b) => a - b);
  };

  const Timer = pyClass('Timer', () => {
    let task = null;
    const t = {
      init(a, k) {
        if (task) tasks.splice(tasks.indexOf(task), 1);
        const period = k.has('freq') ? 1000 / nv(k.get('freq')) : num(k.get('period'), 1000);
        const periodic = nv(k.get('mode') ?? 1) === 1;
        const cb = k.get('callback');
        task = { due: sim.t + period, period: periodic ? period : 0, run: function* () { yield* call(cb, [t]); } };
        tasks.push(task);
        return null;
      },
      deinit() { if (task) tasks.splice(tasks.indexOf(task), 1); task = null; return null; },
    };
    return t;
  }, { ONE_SHOT: 0, PERIODIC: 1 });

  const machine = {
    Pin, PWM, ADC, I2C, SoftI2C: I2C, Timer,
    SPI: pyClass('SPI', () => ({ write() { return null; }, read: () => '', init() { return null; } })),
    UART: pyClass('UART', (a, k, line) => {
      // machine.UART(id, baudrate, tx=Pin(..), rx=Pin(..), timeout=ms): a hardware UART on pins (sim/uart.ts).
      const id = num(a[0], 0);
      const name = `UART${id}`;
      if (!uartPins(mcu.id, name) && !k?.has?.('tx')) throw new CodeError(`UART(${id}) does not exist on the ${mcu.name}`, line, 1, 'ValueError');
      let port = null;
      const init = (args, kk) => {
        const baud = num(kw(kk, 'baudrate', args[0], port?.baud ?? 9600));
        const tx = kk?.has?.('tx') ? gpioOf(kk.get('tx'), line) : undefined, rx = kk?.has?.('rx') ? gpioOf(kk.get('rx'), line) : undefined;
        port = sim.openPort(name, baud, rx, tx);
        port.timeout = num(kw(kk, 'timeout', undefined, 0));
        return null;
      };
      init(a.slice(1), k);
      return {
        init: (args, kk) => init(args, kk),
        deinit: () => { port.open = false; return null; },
        write: ([b]) => { const t = bytesText(b); sim.root.uartSend(port, [...t].map((c) => c.charCodeAt(0) & 0xff)); return t.length; },
        any: () => port.available(),
        read: function* ([n]) { return yield* readSome(port, n === undefined || n === null ? Infinity : num(n), null, true); },
        readline: function* () { return yield* readSome(port, Infinity, 10, true); },
        readinto: function* ([buf, n]) { const t = yield* readSome(port, n === undefined ? buf.length : num(n), null, true); if (t === null) return null; [...t].forEach((c, i) => { buf[i] = c.charCodeAt(0); }); return t.length; },
        flush: () => null, txdone: () => true, sendbreak: () => null,
      };
    }, { INV_TX: 1, INV_RX: 2, RTS: 1, CTS: 2 }),
    time_pulse_us: ([pin, lvl, timeout]) => {
      const g = gpioOf(pin);
      const r = host.pulseIn(g, nv(lvl), num(timeout, 1000000));
      return r ? r : -1;
    },
    freq: () => (mcu.id === 'rp2040' ? 125000000 : mcu.id === 'esp32' ? 240000000 : 80000000),
    reset: () => { throw new CodeError('machine.reset() restarted the board', interp.line, 1, 'Reset'); },
    soft_reset: () => null,
    unique_id: () => 'e6614c311b',
    idle: () => null,
    lightsleep: function* ([ms]) { yield* sleepMs(num(ms)); },
    deepsleep: function* ([ms]) { yield* sleepMs(num(ms)); },
    disable_irq: () => 0, enable_irq: () => null,
  };

  // ---------------------------------------------------------------- sensor / display drivers
  const dhtClass = (type) => pyClass(`DHT${type}`, ([pin], k, line) => {
    const g = gpioOf(pin, line);
    const d = libs.classes.DHT(g, type);
    let t = NaN, h = NaN;
    return {
      measure() {
        t = d.readTemperature(); h = d.readHumidity();
        if (Number.isNaN(t)) oserror('[Errno 110] ETIMEDOUT — the DHT sensor did not answer (check VCC, GND and the DATA wire)');
        return null;
      },
      temperature: () => (type === 11 ? Math.round(t) : fl(t)),
      humidity: () => (type === 11 ? Math.round(h) : fl(h)),
    };
  });
  const dht = { DHT11: dhtClass(11), DHT22: dhtClass(22) };

  const neopixel = {
    NeoPixel: pyClass('NeoPixel', ([pin, n], k, line) => {
      const g = gpioOf(pin, line);
      const count = nv(n);
      const strip = libs.classes.Adafruit_NeoPixel(count, g);
      strip.begin();
      const buf = Array.from({ length: count }, () => tup([0, 0, 0]));
      const np = {
        n: count,
        __len__: () => count,
        __getitem__: (i) => buf[nv(i) < 0 ? count + nv(i) : nv(i)],
        __setitem__: (i, c) => { const k2 = nv(i) < 0 ? count + nv(i) : nv(i); if (k2 >= 0 && k2 < count) buf[k2] = c; },
        fill([c]) { for (let i = 0; i < count; i++) buf[i] = c; return null; },
        write() {
          buf.forEach((c, i) => strip.setPixelColor({ v: i }, { v: nv(c[0]) }, { v: nv(c[1]) }, { v: nv(c[2]) }));
          strip.show();
          return null;
        },
      };
      return np;
    }),
  };

  const ssd1306 = {
    SSD1306_I2C: pyClass('SSD1306_I2C', ([w, h, i2c, addr]) => {
      const d = libs.classes.Adafruit_SSD1306(nv(w), nv(h));
      d.begin({ v: 2 }, { v: num(addr, 0x3c) });
      const c = (x) => num(x, 1);
      return {
        width: nv(w), height: nv(h),
        text([s, x, y, col]) { d.setTextSize({ v: 1 }); d.setTextColor({ v: c(col) }); d.setCursor({ v: nv(x) }, { v: nv(y) }); d.print({ v: str(s), t: 's' }); return null; },
        fill([col]) { d.fillScreen({ v: nv(col) }); return null; },
        pixel([x, y, col]) { if (col === undefined) return d.buf[nv(y) * d.w + nv(x)] || 0; d.px(nv(x), nv(y), nv(col)); return null; },
        hline([x, y, len, col]) { d.line(nv(x), nv(y), nv(x) + nv(len) - 1, nv(y), c(col)); return null; },
        vline([x, y, len, col]) { d.line(nv(x), nv(y), nv(x), nv(y) + nv(len) - 1, c(col)); return null; },
        line([x0, y0, x1, y1, col]) { d.line(nv(x0), nv(y0), nv(x1), nv(y1), c(col)); return null; },
        rect([x, y, ww, hh, col, f]) { const a = [x, y, ww, hh, col ?? 1].map(W); if (truthy(f)) d.fillRect(...a); else d.drawRect(...a); return null; },
        fill_rect([x, y, ww, hh, col]) { d.fillRect(...[x, y, ww, hh, col ?? 1].map(W)); return null; },
        ellipse([x, y, rx, ry, col, f]) { d.circle(nv(x), nv(y), nv(rx), c(col), truthy(f)); return null; },
        scroll() { return null; },
        show() { d.display(); return null; },
        invert([v]) { d.invertDisplay({ v: truthy(v) ? 1 : 0 }); return null; },
        contrast() { return null; }, poweroff() { d.dev.on = false; return null; }, poweron() { d.dev.on = true; return null; },
      };
    }),
  };

  const makeLcd = ([i2c, addr, rows, cols]) => {
    const l = libs.classes.LiquidCrystal_I2C(num(addr, 0x27), num(cols, 16), num(rows, 2));
    l.init(); l.backlight();
    return {
      putstr([s]) {
        for (const ch of str(s)) {
          if (ch === '\n') { l.dev.cx = 0; l.dev.cy = Math.min(l.dev.rows - 1, l.dev.cy + 1); continue; }
          l.print({ v: ch, t: 's' });
          if (l.dev.cx >= l.dev.cols && l.dev.cy < l.dev.rows - 1) { l.dev.cx = 0; l.dev.cy++; }
        }
        return null;
      },
      putchar([ch]) { l.print({ v: str(ch), t: 's' }); return null; },
      move_to([col, row]) { l.setCursor({ v: nv(col) }, { v: nv(row) }); return null; },
      clear() { l.clear(); return null; },
      home() { l.home(); return null; },
      backlight_on() { l.backlight(); return null; }, backlight_off() { l.noBacklight(); return null; },
      display_on() { l.display(); return null; }, display_off() { l.noDisplay(); return null; },
      show_cursor() { l.cursor(); return null; }, hide_cursor() { l.noCursor(); return null; },
      blink_cursor_on() { return null; }, blink_cursor_off() { return null; },
    };
  };
  const i2cLcd = { I2cLcd: pyClass('I2cLcd', makeLcd) };

  /** Common community driver: `from hcsr04 import HCSR04`. */
  const hcsr04 = {
    HCSR04: pyClass('HCSR04', (a, k, line) => {
      const trig = check(gpioOf(kw(k, 'trigger_pin', a[0]), line), line), echo = check(gpioOf(kw(k, 'echo_pin', a[1]), line), line);
      host.pinMode(trig, 1, line); host.pinMode(echo, 0, line);
      const us = () => { write(trig, 1); write(trig, 0); return host.pulseIn(echo, 1, 30000); };
      return {
        distance_cm: () => { const t = us(); if (!t) oserror('Out of range'); return fl(t / 58.3); },
        distance_mm: () => { const t = us(); if (!t) oserror('Out of range'); return Math.round((t / 58.3) * 10); },
      };
    }),
  };

  /** `from servo import Servo`: a small common helper class (50 Hz PWM). */
  const servo = {
    Servo: pyClass('Servo', (a, k, line) => {
      const g = check(gpioOf(a[0], line), line);
      let angle = 90;
      const apply = () => setPwm(g, (500 + (angle / 180) * 2000) / 20000, 50);
      apply();
      return {
        write([deg]) { angle = Math.max(0, Math.min(180, nv(deg))); apply(); return null; },
        angle([deg]) { if (deg === undefined) return angle; angle = Math.max(0, Math.min(180, nv(deg))); apply(); return null; },
        write_angle([deg]) { angle = Math.max(0, Math.min(180, nv(deg))); apply(); return null; },
        write_us([us]) { angle = Math.max(0, Math.min(180, ((nv(us) - 500) / 2000) * 180)); apply(); return null; },
        deinit() { sim.setPinOut(g, (p) => { p.servo = null; p.out = 0; }); return null; },
      };
    }),
    /** PCA9685 16-channel servo driver (micropython-adafruit-pca9685): Servos(i2c).position(index, degrees=). */
    Servos: pyClass('Servos', (a, k) => {
      sim.pca ||= new Map();
      const minUs = num(k?.get('min_us'), 500), maxUs = num(k?.get('max_us'), 2500), range = num(k?.get('degrees'), 180);
      return {
        position([index, deg], kw2) {
          const d = kw2?.has?.('degrees') ? kw2.get('degrees') : deg;
          const us = kw2?.has?.('us') ? kw2.get('us') : null;
          sim.pca.set(nv(index), us !== null ? nv(us) : minUs + (Math.max(0, Math.min(range, nv(d))) / range) * (maxUs - minUs));
          return null;
        },
        release([index]) { sim.pca.delete(nv(index)); return null; },
      };
    }),
  };

  // ---------------------------------------------------------------- standard library bits
  let seed = 12345;
  const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x80000000; };
  const random = {
    random: () => fl(rnd()),
    randint: ([a, b]) => nv(a) + Math.floor(rnd() * (nv(b) - nv(a) + 1)),
    randrange: ([a, b, s]) => { if (b === undefined) return Math.floor(rnd() * nv(a)); const st = num(s, 1); const n = Math.ceil((nv(b) - nv(a)) / st); return nv(a) + Math.floor(rnd() * n) * st; },
    uniform: ([a, b]) => fl(nv(a) + rnd() * (nv(b) - nv(a))),
    choice: ([seq]) => seq[Math.floor(rnd() * seq.length)],
    getrandbits: ([n]) => Math.floor(rnd() * 2 ** nv(n)),
    seed: ([s]) => { seed = num(s, Date.now()) & 0x7fffffff; return null; },
    shuffle: ([l]) => { for (let i = l.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [l[i], l[j]] = [l[j], l[i]]; } return null; },
  };
  const m1 = (f) => ([x]) => fl(f(nv(x)));
  const math = {
    pi: fl(Math.PI), e: fl(Math.E), tau: fl(Math.PI * 2), inf: fl(Infinity), nan: fl(NaN),
    sqrt: m1(Math.sqrt), sin: m1(Math.sin), cos: m1(Math.cos), tan: m1(Math.tan), asin: m1(Math.asin), acos: m1(Math.acos), atan: m1(Math.atan),
    atan2: ([y, x]) => fl(Math.atan2(nv(y), nv(x))), exp: m1(Math.exp), fabs: m1(Math.abs), log10: m1(Math.log10), log2: m1(Math.log2),
    log: ([x, b]) => fl(b === undefined ? Math.log(nv(x)) : Math.log(nv(x)) / Math.log(nv(b))),
    pow: ([a, b]) => fl(nv(a) ** nv(b)), floor: ([x]) => Math.floor(nv(x)), ceil: ([x]) => Math.ceil(nv(x)), trunc: ([x]) => Math.trunc(nv(x)),
    degrees: m1((x) => (x * 180) / Math.PI), radians: m1((x) => (x * Math.PI) / 180), isnan: ([x]) => Number.isNaN(nv(x)), isinf: ([x]) => !Number.isFinite(nv(x)) && !Number.isNaN(nv(x)),
    hypot: (a) => fl(Math.hypot(...a.map(nv))), copysign: ([a, b]) => fl(Math.sign(nv(b) || 1) * Math.abs(nv(a))), fmod: ([a, b]) => fl(nv(a) % nv(b)),
  };
  const exitProgram = () => { const e = new Error('exit'); e.pyExit = true; throw e; };
  const sys = { exit: exitProgram, platform: mcu.id === 'bcm2711' ? 'linux' : mcu.id, implementation: { name: mcu.id === 'bcm2711' ? 'cpython' : 'micropython' }, version: '3.4.0', stdin: { readline: function* () { for (;;) { const k = sim.serialIn.indexOf(10); if (k >= 0) return String.fromCharCode(...sim.serialIn.splice(0, k + 1)); yield { delay: 20 }; } }, read: function* ([n]) { const want = n === undefined ? 1 : Math.max(1, num(n)); for (;;) { if (sim.serialIn.length >= want) return String.fromCharCode(...sim.serialIn.splice(0, want)); yield { delay: 10 }; } } }, print_exception: ([e]) => { host.print?.(str(e)); return null; } };
  const gc = { collect: () => null, mem_free: () => 187000, mem_alloc: () => 24000, enable: () => null, disable: () => null };
  const micropython = { const: ([x]) => x, mem_info: () => null, opt_level: () => 0, native: ([f]) => f, viper: ([f]) => f, schedule: function* ([fn, arg]) { yield* call(fn, [arg]); return null; } };

  // ---------------------------------------------------------------- asyncio / uasyncio
  let loop = null;
  const getLoop = () => (loop ||= new EventLoop(() => sim.t));
  const asyncio = {
    run: function* ([coro]) { const l = getLoop(); return yield* l.runUntil(l.spawn(coro)); },
    create_task: ([coro]) => getLoop().spawn(coro),
    sleep: ([s]) => new AsyncSleep(num(s) * 1000),
    sleep_ms: ([ms]) => new AsyncSleep(num(ms)),
    gather: (args) => new Gather(args.map((c) => getLoop().spawn(c))),
    get_event_loop: () => {
      const l = getLoop();
      return {
        create_task: ([c]) => l.spawn(c),
        run_forever: function* () { return yield* l.runUntil(new Task({ name: 'forever' })); },
        run_until_complete: function* ([c]) { return yield* l.runUntil(l.spawn(c)); },
      };
    },
    new_event_loop: () => asyncio.get_event_loop(),
    Event: pyClass('Event', () => {
      let flag = false;
      return {
        set() { flag = true; return null; }, clear() { flag = false; return null; }, is_set: () => flag,
        wait: () => ({ *__await__() { while (!flag) yield { asleep: 1 }; return true; } }),
      };
    }),
  };

  // ---------------------------------------------------------------- json / ujson
  const toJson = (v) => {
    if (v === null || v === undefined) return 'null';
    if (v === true || v === false) return String(v);
    if (typeof v === 'number') return String(v);
    if (v instanceof PyFloat) return String(v.v);
    if (typeof v === 'string') return JSON.stringify(v);
    if (Array.isArray(v)) return `[${v.map(toJson).join(', ')}]`;
    if (v instanceof Map) return `{${[...v].map(([k, x]) => `${JSON.stringify(String(k))}: ${toJson(x)}`).join(', ')}}`;
    throw new CodeError(`Object of type ${repr(v)} is not JSON serializable`, interp?.line || 1, 1, 'TypeError');
  };
  const fromJson = (x) => {
    if (x === null) return null;
    if (Array.isArray(x)) return x.map(fromJson);
    if (typeof x === 'object') return new Map(Object.entries(x).map(([k, v]) => [k, fromJson(v)]));
    if (typeof x === 'number' && !Number.isInteger(x)) return fl(x);
    return x;
  };
  const json = {
    dumps: ([v]) => toJson(v),
    loads: ([s]) => { try { return fromJson(JSON.parse(str(s))); } catch (e) { throw new CodeError(`invalid JSON: ${e.message}`, interp?.line || 1, 1, 'ValueError'); } },
  };
  // Networking (network, urequests, umqtt, socket, ntptime / requests, paho-mqtt): see pynet.js.
  let pyNet = null;
  const getNet = () => pyNet || (pyNet = makePyNet(sim, { pyClass, call, sleepMs, tasks, kw, num, tup, toJson, fromJson, interp: () => interp }));
  const lazyAt = (f) => new Proxy({}, { get: (_, p) => f()[p], has: (_, p) => p in f(), ownKeys: () => Reflect.ownKeys(f()), getOwnPropertyDescriptor: (_, p) => (p in f() ? { value: f()[p], enumerable: true, configurable: true } : undefined) });
  const lazy = (k) => lazyAt(() => getNet()[k]);
  // ROS 2 (rclpy, message packages, tf2_ros) on the Raspberry Pi: see ros/rclpy.js.
  let ros = null;
  const getRos = () => ros || (ros = makeRclpy(sim, { pyClass, call, sleepMs, kw, num, interp: () => interp }));
  const ROS_NAMES = ['rclpy', 'rclpy.node', 'rclpy.qos', 'rclpy.action', 'rclpy.executors', 'rclpy.parameter', 'rclpy.duration', 'rclpy.time', 'rclpy.logging', 'rclpy.callback_groups', 'rclpy.exceptions', 'rclpy.task',
    'rcl_interfaces', 'rcl_interfaces.msg', 'tf2_ros', 'tf2_ros.buffer', 'tf2_ros.transform_listener', 'tf2_ros.transform_broadcaster', 'tf2_ros.static_transform_broadcaster', 'tf_transformations'];
  const rosModules = () => {
    const out = {};
    for (const n of ROS_NAMES) out[n] = lazyAt(() => getRos().modules[n]);
    for (const p of ['std_msgs', 'geometry_msgs', 'sensor_msgs', 'nav_msgs', 'tf2_msgs', 'visualization_msgs', 'trajectory_msgs', 'action_msgs', 'builtin_interfaces', 'std_srvs', 'example_interfaces', 'nav2_msgs', 'control_msgs']) {
      out[p] = lazyAt(() => getRos().modules[p] || {});
      for (const k of ['msg', 'srv', 'action']) out[`${p}.${k}`] = lazyAt(() => getRos().modules[`${p}.${k}`] || {});
    }
    return out;
  };
  const network = lazy('network');

  // ---------------------------------------------------------------- Raspberry Pi: RPi.GPIO
  const bcm = (ch, line) => {
    const n = nv(ch);
    if (pinMode === 'BOARD') {
      const g = PI_BOARD_TO_BCM[n];
      if (g === undefined) throw new CodeError(`Physical pin ${n} is not a GPIO pin (it is power, ground or ID EEPROM)`, line, 1, 'ValueError');
      return g;
    }
    return n;
  };
  const chans = (ch) => (Array.isArray(ch) ? ch : [ch]);
  const GPIO = {
    BCM: 11, BOARD: 10, OUT: 0, IN: 1, HIGH: 1, LOW: 0, PUD_OFF: 20, PUD_DOWN: 21, PUD_UP: 22, RISING: 31, FALLING: 32, BOTH: 33, VERSION: '0.7.1', RPI_INFO: new Map([['P1_REVISION', 3], ['TYPE', 'Pi 4 Model B']]),
    setmode([m]) { pinMode = nv(m) === 10 ? 'BOARD' : 'BCM'; return null; },
    getmode: () => (pinMode === 'BOARD' ? 10 : 11),
    setwarnings() { return null; },
    setup(a, k, line) {
      const dir = nv(kw(k, 'direction', a[1], 0));
      const pud = nv(kw(k, 'pull_up_down', a[2], 20));
      const init = kw(k, 'initial', a[3], null);
      for (const ch of chans(a[0])) {
        const g = check(bcm(ch, line), line);
        if (dir === 0) { host.pinMode(g, 1, line); if (init !== null) write(g, truthy(init)); } else host.pinMode(g, pud === 22 ? 2 : pud === 21 ? 3 : 0, line);
      }
      return null;
    },
    output([ch, v], k, line) {
      const vals = Array.isArray(v) ? v : null;
      chans(ch).forEach((c, i) => write(check(bcm(c, line), line), truthy(vals ? vals[i] : v)));
      return null;
    },
    input([ch], k, line) { return level(check(bcm(ch, line), line)); },
    cleanup([ch], k, line) {
      const list = ch === undefined ? [...sim.pins.keys()] : chans(ch).map((c) => bcm(c, line));
      for (const g of list) { if (sim.pins.has(g)) sim.setPinOut(g, (p) => { p.mode = 0; p.pwm = null; p.servo = null; p.out = 0; }); }
      watchers.length = 0;
      return null;
    },
    PWM: pyClass('PWM', ([ch, f], k, line) => {
      const g = check(bcm(ch, line), line);
      let freq = num(f, 50), dc = 0, on = false;
      const apply = () => setPwm(g, on ? dc / 100 : 0, freq);
      return {
        start([d]) { dc = Math.max(0, Math.min(100, num(d))); on = true; host.pinMode(g, 1, line); apply(); return null; },
        ChangeDutyCycle([d]) { dc = Math.max(0, Math.min(100, num(d))); apply(); return null; },
        ChangeFrequency([fr]) { freq = Math.max(0.1, num(fr)); apply(); return null; },
        stop() { on = false; apply(); return null; },
      };
    }),
    add_event_detect(a, k, line) {
      const g = check(bcm(a[0], line), line);
      const edge = nv(kw(k, 'edge', a[1], 33));
      const cb = kw(k, 'callback', a[2], null);
      const w = { gpio: g, last: level(g), events: 0, cbs: cb ? [cb] : [], ch: a[0], fn: function* (now) {
        if (!((now && edge !== 32) || (!now && edge !== 31))) return;
        w.events++;
        for (const c of w.cbs) yield* call(c, [w.ch]);
      } };
      watchers.push(w);
      return null;
    },
    add_event_callback([ch, cb], k, line) { const g = bcm(ch, line); const w = watchers.find((x) => x.gpio === g); if (w) w.cbs.push(cb); return null; },
    remove_event_detect([ch], k, line) { const g = bcm(ch, line); for (let i = watchers.length - 1; i >= 0; i--) if (watchers[i].gpio === g) watchers.splice(i, 1); return null; },
    event_detected([ch], k, line) { const g = bcm(ch, line); const w = watchers.find((x) => x.gpio === g); if (!w || !w.events) return false; w.events = 0; return true; },
    wait_for_edge: function* (a, k, line) {
      const g = check(bcm(a[0], line), line);
      const edge = nv(kw(k, 'edge', a[1], 33));
      const timeout = kw(k, 'timeout', a[2], null);
      const end = timeout === null ? Infinity : sim.t + nv(timeout);
      let last = level(g);
      while (sim.t < end) {
        yield* sleepMs(1);
        const now = level(g);
        if (now !== last && ((now && edge !== 32) || (!now && edge !== 31))) return a[0];
        last = now;
      }
      return null;
    },
  };
  const RPi = { GPIO };

  // ---------------------------------------------------------------- Raspberry Pi: gpiozero
  const zpin = (p, line) => {
    if (typeof p === 'string') { const m = p.match(/^(?:GPIO|BCM)?(\d+)$/i) || p.match(/^BOARD(\d+)$/i); if (m) return check(/BOARD/i.test(p) ? PI_BOARD_TO_BCM[+m[1]] : +m[1], line); }
    return check(nv(p), line);
  };
  const device = (props) => {
    // gpiozero devices expose Python properties: route attribute reads/writes through getters/setters.
    const obj = { ...props.methods };
    obj.__getattr__ = (name) => (props.get?.[name] ? props.get[name]() : undefined);
    obj.__setattr__ = (name, v) => { if (props.set?.[name]) props.set[name](v); else obj[name] = v; };
    obj.close = () => null;
    return obj;
  };
  const blinker = (g, apply) => {
    let task = null;
    const stop = () => { if (task) { tasks.splice(tasks.indexOf(task), 1); task = null; } };
    const start = (onMs, offMs, n, fade) => {
      stop();
      let count = 0, phase = 1;
      apply(1);
      task = { due: sim.t + onMs, period: 0, run: function* () {
        phase = 1 - phase;
        apply(phase);
        if (!phase) count++;
        if (n !== null && count >= n) { task = null; return; }
        task.due = sim.t + (phase ? onMs : offMs);
        tasks.push(task);
      } };
      tasks.push(task);
    };
    return { start, stop };
  };
  const outputDevice = (name, { pwm = false } = {}) => pyClass(name, (a, k, line) => {
    const g = zpin(kw(k, 'pin', a[0]), line);
    const activeHigh = truthy(kw(k, 'active_high', a[1], true));
    let value = truthy(kw(k, 'initial_value', a[2], false)) ? 1 : 0;
    host.pinMode(g, 1, line);
    const apply = (v) => {
      value = v;
      const out = activeHigh ? v : 1 - v;
      if (pwm) setPwm(g, out, num(k.get('frequency'), 100)); else write(g, out >= 0.5);
    };
    apply(value);
    const b = blinker(g, apply);
    return device({
      methods: {
        on() { b.stop(); apply(1); return null; },
        off() { b.stop(); apply(0); return null; },
        toggle() { b.stop(); apply(value ? 0 : 1); return null; },
        blink(a2, k2) { b.start(num(kw(k2, 'on_time', a2[0], 1)) * 1000, num(kw(k2, 'off_time', a2[1], 1)) * 1000, kw(k2, 'n', a2[pwm ? 4 : 2], null) === null ? null : nv(kw(k2, 'n', a2[pwm ? 4 : 2])), false); return null; },
        beep(a2, k2) { b.start(num(kw(k2, 'on_time', a2[0], 1)) * 1000, num(kw(k2, 'off_time', a2[1], 1)) * 1000, null); return null; },
        pulse(a2, k2) { b.start(num(kw(k2, 'fade_in_time', a2[0], 1)) * 1000, num(kw(k2, 'fade_out_time', a2[1], 1)) * 1000, null); return null; },
      },
      get: { value: () => (pwm ? fl(value) : value), is_lit: () => value > 0, is_active: () => value > 0, pin: () => `GPIO${g}` },
      set: { value: (v) => { b.stop(); apply(pwm ? Math.max(0, Math.min(1, nv(v))) : truthy(v) ? 1 : 0); } },
    });
  });
  const inputDevice = (name, { pullDefault = true, activeName = 'is_pressed', whenOn = 'when_pressed', whenOff = 'when_released', waitOn = 'wait_for_press', waitOff = 'wait_for_release', active = (v, pull) => (pull ? !v : !!v) } = {}) => pyClass(name, (a, k, line) => {
    const g = zpin(kw(k, 'pin', a[0]), line);
    const pull = truthy(kw(k, 'pull_up', a[1], pullDefault));
    host.pinMode(g, pull ? 2 : 0, line);
    const isOn = () => active(level(g), pull);
    const cbs = { on: null, off: null };
    let dev;
    watchers.push({ gpio: g, last: level(g), fn: function* () {
      const on = isOn();
      const cb = on ? cbs.on : cbs.off;
      if (cb !== null) yield* call(cb, cb?.params?.length ? [dev] : []);
    } });
    const wait = (want) => function* (a2, k2) {
      const timeout = kw(k2, 'timeout', a2[0], null);
      const end = timeout === null ? Infinity : sim.t + nv(timeout) * 1000;
      while (isOn() !== want && sim.t < end) yield* sleepMs(2);
      return isOn() === want;
    };
    dev = device({
      methods: { [waitOn]: wait(true), [waitOff]: wait(false), wait_for_active: wait(true), wait_for_inactive: wait(false) },
      get: { [activeName]: isOn, is_active: isOn, value: () => (isOn() ? 1 : 0), pin: () => `GPIO${g}`, [whenOn]: () => cbs.on, [whenOff]: () => cbs.off },
      set: { [whenOn]: (fn) => { cbs.on = fn; }, [whenOff]: (fn) => { cbs.off = fn; }, when_activated: (fn) => { cbs.on = fn; }, when_deactivated: (fn) => { cbs.off = fn; } },
    });
    return dev;
  });
  const servoDevice = (angular) => pyClass(angular ? 'AngularServo' : 'Servo', (a, k, line) => {
    const g = zpin(kw(k, 'pin', a[0]), line);
    const minA = num(k.get('min_angle'), -90), maxA = num(k.get('max_angle'), 90);
    const minW = num(k.get('min_pulse_width'), 0.001) * 1e6, maxW = num(k.get('max_pulse_width'), 0.002) * 1e6;
    let v = num(kw(k, 'initial_value', a[1], 0));
    const apply = () => { if (v === null) { sim.setPinOut(g, (p) => { p.servo = null; p.out = 0; }); return; } const us = minW + ((v + 1) / 2) * (maxW - minW); setPwm(g, us / 20000, 50); };
    host.pinMode(g, 1, line);
    apply();
    return device({
      methods: { min() { v = -1; apply(); return null; }, mid() { v = 0; apply(); return null; }, max() { v = 1; apply(); return null; }, detach() { v = null; apply(); return null; } },
      get: { value: () => (v === null ? null : fl(v)), angle: () => (v === null ? null : fl(minA + ((v + 1) / 2) * (maxA - minA))) },
      set: {
        value: (x) => { v = x === null ? null : Math.max(-1, Math.min(1, nv(x))); apply(); },
        angle: (x) => { v = x === null ? null : Math.max(-1, Math.min(1, ((nv(x) - minA) / (maxA - minA)) * 2 - 1)); apply(); },
      },
    });
  });
  const DistanceSensor = pyClass('DistanceSensor', (a, k, line) => {
    const echo = zpin(kw(k, 'echo', a[0]), line), trig = zpin(kw(k, 'trigger', a[1]), line);
    const maxD = num(k.get('max_distance'), 1);
    host.pinMode(trig, 1, line); host.pinMode(echo, 0, line);
    const measure = () => { write(trig, 1); write(trig, 0); const us = host.pulseIn(echo, 1, 30000); return us ? Math.min(maxD, us / 5830) : maxD; };
    return device({ methods: {}, get: { distance: () => fl(measure()), value: () => fl(measure() / maxD), max_distance: () => fl(maxD) } });
  });
  const RGBLED = pyClass('RGBLED', (a, k, line) => {
    const pins = ['red', 'green', 'blue'].map((n, i) => zpin(kw(k, n, a[i]), line));
    const activeHigh = truthy(kw(k, 'active_high', a[3], true));
    let color = [0, 0, 0];
    pins.forEach((g) => host.pinMode(g, 1, line));
    const apply = () => pins.forEach((g, i) => setPwm(g, activeHigh ? color[i] : 1 - color[i], 100));
    apply();
    return device({
      methods: { on() { color = [1, 1, 1]; apply(); return null; }, off() { color = [0, 0, 0]; apply(); return null; }, toggle() { color = color.map((c) => 1 - c); apply(); return null; } },
      get: { color: () => tup(color.map(fl)), value: () => tup(color.map(fl)), red: () => fl(color[0]), green: () => fl(color[1]), blue: () => fl(color[2]) },
      set: { color: (c) => { color = [...c].map((x) => Math.max(0, Math.min(1, nv(x)))); apply(); }, value: (c) => { color = [...c].map((x) => Math.max(0, Math.min(1, nv(x)))); apply(); },
        red: (x) => { color[0] = nv(x); apply(); }, green: (x) => { color[1] = nv(x); apply(); }, blue: (x) => { color[2] = nv(x); apply(); } },
    });
  });
  const Motor = pyClass('Motor', (a, k, line) => {
    const f = zpin(kw(k, 'forward', a[0]), line), b = zpin(kw(k, 'backward', a[1]), line);
    // enable= (an L298N ENA / ENB pin): direction on forward / backward, speed as PWM on enable.
    const en = kw(k, 'enable', a[2] ?? null);
    const e = en === null || en === undefined ? null : zpin(en, line);
    host.pinMode(f, 1, line); host.pinMode(b, 1, line);
    if (e !== null) host.pinMode(e, 1, line);
    let v = 0;
    const apply = () => {
      if (e === null) { setPwm(f, Math.max(0, v), 100); setPwm(b, Math.max(0, -v), 100); return; }
      setPwm(f, v > 0 ? 1 : 0, 100); setPwm(b, v < 0 ? 1 : 0, 100); setPwm(e, Math.abs(v), 100);
    };
    apply();
    return device({
      methods: {
        forward([s]) { v = num(s, 1); apply(); return null; }, backward([s]) { v = -num(s, 1); apply(); return null; },
        stop() { v = 0; apply(); return null; }, reverse() { v = -v; apply(); return null; },
      },
      get: { value: () => fl(v), is_active: () => v !== 0 },
      set: { value: (x) => { v = Math.max(-1, Math.min(1, nv(x))); apply(); } },
    });
  });
  /** MCP3008 ADC chip on the Pi's SPI0 pins: reads the real voltage on its CHx input. */
  const MCP3008 = pyClass('MCP3008', (a, k) => {
    const ch = num(kw(k, 'channel', a[0], 0));
    const read = () => {
      for (const p of Object.values(sim.store.state.parts)) {
        if (p.type !== 'ic-mcp3008') continue;
        const n = (pin) => sim.world.netlist.netOf.get(nodeKey(p.id, pin));
        const vref = sim.netVoltage(n('VREF')) - sim.netVoltage(n('AGND'));
        const vdd = sim.netVoltage(n('VDD')) - sim.netVoltage(n('DGND'));
        const net = (g) => sim.topo().gpioNet.get(g);
        if (vdd < 2.6 || vref < 0.5) continue;
        if (n('CLK') !== net(11) || n('DOUT') !== net(9) || n('DIN') !== net(10)) continue;
        return Math.max(0, Math.min(1, (sim.netVoltage(n(`CH${ch}`)) - sim.netVoltage(n('AGND'))) / vref));
      }
      return 0;
    };
    return device({ methods: {}, get: { value: () => fl(Math.round(read() * 1023) / 1023), raw_value: () => Math.round(read() * 1023), voltage: () => fl(read() * 3.3) } });
  });
  const gpiozero = {
    LED: outputDevice('LED'), PWMLED: outputDevice('PWMLED', { pwm: true }), Buzzer: outputDevice('Buzzer'), DigitalOutputDevice: outputDevice('DigitalOutputDevice'),
    OutputDevice: outputDevice('OutputDevice'), PWMOutputDevice: outputDevice('PWMOutputDevice', { pwm: true }),
    TonalBuzzer: pyClass('TonalBuzzer', (a, k, line) => {
      const g = zpin(kw(k, 'pin', a[0]), line);
      host.pinMode(g, 1, line);
      return device({ methods: { play([tone]) { const f = typeof tone === 'string' ? noteFreq(tone) : nv(tone); setPwm(g, 0.5, f); return null; }, stop() { setPwm(g, 0, 440); return null; } } });
    }),
    Button: inputDevice('Button'),
    DigitalInputDevice: inputDevice('DigitalInputDevice', { pullDefault: false, activeName: 'is_active', whenOn: 'when_activated', whenOff: 'when_deactivated', waitOn: 'wait_for_active', waitOff: 'wait_for_inactive' }),
    MotionSensor: inputDevice('MotionSensor', { pullDefault: false, activeName: 'motion_detected', whenOn: 'when_motion', whenOff: 'when_no_motion', waitOn: 'wait_for_motion', waitOff: 'wait_for_no_motion' }),
    LineSensor: inputDevice('LineSensor', { pullDefault: false, activeName: 'line_detected', whenOn: 'when_line', whenOff: 'when_no_line', waitOn: 'wait_for_line', waitOff: 'wait_for_no_line' }),
    Servo: servoDevice(false), AngularServo: servoDevice(true), DistanceSensor, RGBLED, Motor, MCP3008,
  };
  const signal = { pause: function* () { for (;;) yield* sleepMs(1000); } };

  // ---------------------------------------------------------------- adafruit_servokit (PCA9685 servo HAT / bonnet)
  // ServoKit(channels=16): kit.servo[n].angle = 0..180 (default 750–2250 µs, like the real library),
  // kit.servo[n].set_pulse_width_range(min, max), kit.servo[n].actuation_range, kit.continuous_servo[n].throttle.
  const ServoKit = pyClass('ServoKit', (a, k) => {
    sim.pca ||= new Map();
    const n = num(kw(k, 'channels', a[0], 16), 16);
    const servos = [], conts = [];
    for (let ch = 0; ch < n; ch++) {
      let lo = 750, hi = 2250, range = 180, angle = null;
      const apply = () => { if (angle === null) sim.pca.delete(ch); else sim.pca.set(ch, lo + (angle / range) * (hi - lo)); };
      servos.push(device({
        methods: { set_pulse_width_range([mn, mx]) { lo = num(mn, 750); hi = num(mx, 2250); apply(); return null; } },
        get: { angle: () => (angle === null ? null : fl(angle)), actuation_range: () => range },
        set: { angle: (x) => { angle = x === null ? null : Math.max(0, Math.min(range, nv(x))); apply(); }, actuation_range: (x) => { range = nv(x); apply(); } },
      }));
      let thr = null;
      conts.push(device({ get: { throttle: () => (thr === null ? null : fl(thr)) }, set: { throttle: (x) => { thr = x === null ? null : Math.max(-1, Math.min(1, nv(x))); if (thr === null) sim.pca.delete(ch); else sim.pca.set(ch, 1500 + thr * 500); } } }));
    }
    return device({ get: { servo: () => servos, continuous_servo: () => conts } });
  });
  const adafruit_servokit = { ServoKit };

  // ---------------------------------------------------------------- imu / bmp280 (MicroPython drivers: micropython-IMU, micropython-bmp280)
  const i2cModule = (type) => {
    const p = Object.values(sim.store.state.parts).find((q) => q.type === type) || sim.virtualI2c?.get(type);
    return p ? p.props : null;
  };
  const vec3 = (f) => device({ get: { x: () => fl(f()[0]), y: () => fl(f()[1]), z: () => fl(f()[2]), xyz: () => tup(f().map(fl)) } });
  const imu = {
    MPU6050: pyClass('MPU6050', () => {
      // micropython-IMU reports acceleration in g and rotation in degrees per second.
      const acc = () => { const p = i2cModule('mpu6050') || { roll: 0, pitch: 0 }; const r = (p.roll * Math.PI) / 180, pi = (p.pitch * Math.PI) / 180; return [-Math.sin(pi), Math.sin(r) * Math.cos(pi), Math.cos(r) * Math.cos(pi)]; };
      const gyr = () => { const p = i2cModule('mpu6050') || {}; return [p.gx || 0, p.gy || 0, p.gz || 0]; };
      return device({ get: { accel: () => vec3(acc), gyro: () => vec3(gyr), temperature: () => fl(i2cModule('mpu6050')?.celsius ?? 25) } });
    }),
  };
  const bmp280 = {
    BMP280: pyClass('BMP280', () => device({ get: { pressure: () => fl((i2cModule('bmp280')?.hpa ?? 1013.25) * 100), temperature: () => fl(i2cModule('bmp280')?.celsius ?? 25) } })),
  };

  // ---------------------------------------------------------------- dronekit / drone (Raspberry Pi companion computer)
  // The Pi talks to the drone's flight firmware (sim.drone, present while the drone is in the Play area).
  const waitDrone = function* () {
    let told = false;
    while (!sim.drone) {
      if (!told) { host.objects.Serial.print({ v: 'Waiting for the flight controller: open the Play area with the drone on the bench.\n' }); told = true; }
      yield* sleepMs(200);
    }
    return sim.drone;
  };
  const modeName = (m) => str(m?.__getattr__ ? m.__getattr__('name') : m);
  const VehicleMode = pyClass('VehicleMode', ([name]) => device({ get: { name: () => str(name) }, methods: { __repr__: () => 'VehicleMode:' + str(name), __str__: () => 'VehicleMode:' + str(name), __eq__: ([o]) => modeName(o) === str(name) } }));
  const LocationGlobalRelative = pyClass('LocationGlobalRelative', ([lat, lon, alt]) => device({ get: { lat: () => fl(nv(lat)), lon: () => fl(nv(lon)), alt: () => fl(alt === undefined || alt === null ? 0 : nv(alt)) } }));
  const makeVehicle = () => {
    const d = () => sim.drone;
    const st = () => d()?.state || { n: 0, e: 0, alt: 0, vn: 0, ve: 0, vup: 0, roll: 0, pitch: 0, yaw: 0, lat: 47.397742, lon: 8.545594, armed: false, mode: 'STABILIZE', volts: 0, gps: false, crashed: false };
    const frame = device({ get: { lat: () => fl(st().lat), lon: () => fl(st().lon), alt: () => fl(st().alt) } });
    const loc = device({ get: { global_relative_frame: () => frame, global_frame: () => frame } });
    return device({
      get: {
        armed: () => !!st().armed, is_armable: () => !!d() && !st().crashed, mode: () => VehicleMode([st().mode]),
        location: () => loc, home_location: () => LocationGlobalRelative([d()?.home.lat ?? 47.397742, d()?.home.lon ?? 8.545594, 0]),
        attitude: () => device({ get: { roll: () => fl(st().roll), pitch: () => fl(st().pitch), yaw: () => fl(st().yaw) } }),
        heading: () => Math.round(((st().yaw * 180) / Math.PI + 360) % 360),
        velocity: () => [fl(st().vn), fl(st().ve), fl(-st().vup)], groundspeed: () => fl(Math.hypot(st().vn, st().ve)),
        battery: () => device({ get: { voltage: () => fl(+st().volts.toFixed(2)) } }),
        gps_0: () => device({ get: { fix_type: () => (st().gps ? 3 : 0), satellites_visible: () => (st().gps ? 14 : 0) } }),
      },
      set: {
        armed: (v) => { d()?.arm(truthy(v)); },
        mode: (m) => { d()?.mode(modeName(m)); },
      },
      methods: {
        simple_takeoff([alt]) { d()?.takeoff(nv(alt)); return null; },
        simple_goto([p]) { d()?.gotoGlobal(nv(p.__getattr__('lat')), nv(p.__getattr__('lon')), nv(p.__getattr__('alt'))); return null; },
        // Helpers from the DroneKit examples (send_ned_velocity / condition_yaw), built in here.
        send_velocity([n, e, down, secs]) { d()?.velocity(nv(n), nv(e), -nv(down), secs === undefined ? 1 : nv(secs), sim.t / 1000); return null; },
        condition_yaw([deg]) { d()?.yawTo(nv(deg)); return null; },
        close() { return null; },
        wait_ready: function* () { yield* waitDrone(); return true; },
      },
    });
  };
  const dronekit = {
    VehicleMode, LocationGlobalRelative, LocationGlobal: LocationGlobalRelative,
    connect: function* (a, k) { if (truthy(kw(k, 'wait_ready', a?.[1], false))) yield* waitDrone(); return makeVehicle(); },
  };
  /** Beginner layer: Drone().takeoff(1.5); forward(2); turn(90); land() — each call waits until it is done. */
  const droneMod = {
    Drone: pyClass('Drone', () => {
      const wait = function* (done, secs) { const end = sim.t + secs * 1000; while (!done() && sim.t < end) yield* sleepMs(50); };
      const st = () => sim.drone.state;
      const move = function* (fwd, right, up) {
        const dr = yield* waitDrone();
        const s = st(), y = s.yaw;
        const n = s.n + fwd * Math.cos(y) - right * Math.sin(y), e = s.e + fwd * Math.sin(y) + right * Math.cos(y), alt = Math.max(0.3, s.alt + up);
        dr.gotoLocal(n, e, alt);
        yield* wait(() => Math.hypot(st().n - n, st().e - e) < 0.15 && Math.abs(st().alt - alt) < 0.15 && Math.hypot(st().vn, st().ve) < 0.3, 12);
        return null;
      };
      return device({
        get: { altitude: () => fl(sim.drone?.state.alt ?? 0), battery: () => fl(sim.drone?.state.volts ?? 0), heading: () => Math.round((((sim.drone?.state.yaw ?? 0) * 180) / Math.PI + 360) % 360) },
        methods: {
          takeoff: function* ([h]) { const dr = yield* waitDrone(); const alt = h === undefined ? 1 : nv(h); dr.mode('GUIDED'); dr.arm(true); dr.takeoff(alt); yield* wait(() => st().alt > alt * 0.95, 15); return null; },
          land: function* () { const dr = yield* waitDrone(); dr.mode('LAND'); yield* wait(() => !st().armed, 30); return null; },
          forward: function* ([m]) { return yield* move(nv(m), 0, 0); }, back: function* ([m]) { return yield* move(-nv(m), 0, 0); },
          left: function* ([m]) { return yield* move(0, -nv(m), 0); }, right: function* ([m]) { return yield* move(0, nv(m), 0); },
          up: function* ([m]) { return yield* move(0, 0, nv(m)); }, down: function* ([m]) { return yield* move(0, 0, -nv(m)); },
          turn: function* ([deg]) { const dr = yield* waitDrone(); const want = st().yaw + (nv(deg) * Math.PI) / 180; dr.yawTo((want * 180) / Math.PI); yield* wait(() => Math.abs(Math.atan2(Math.sin(st().yaw - want), Math.cos(st().yaw - want))) < 0.05, 8); return null; },
          hover: function* ([secs]) { yield* sleepMs(num(secs, 1) * 1000); return null; },
        },
      });
    }),
  };

  // ---------------------------------------------------------------- camera vision: picamera2, cv2, numpy (Raspberry Pi); camera (ESP32-CAM)
  // Images are numpy-like: img.shape, img[y, x], img[y0:y1, x0:x1] (a region), len(img).
  const pyImg = (im) => {
    const o = {
      __img: im, __type: 'ndarray',
      __getattr__: (name) => (name === 'shape' ? tup(im.ch === 1 ? [im.h, im.w] : [im.h, im.w, 3]) : name === 'size' ? im.w * im.h * im.ch : name === 'dtype' ? 'uint8' : undefined),
      __len__: () => im.h,
      __getitem__: (idx) => {
        const parts = idx instanceof PyTuple || Array.isArray(idx) ? [...idx] : [idx];
        const rng = (p, n) => (p?.slice === true ? [p.a ?? 0, p.b ?? n] : null);
        const ry = rng(parts[0], im.h), rx = rng(parts[1], im.w);
        if (ry || rx) return pyImg(V.crop(im, ...(ry || [nv(parts[0]), nv(parts[0]) + 1]), ...(rx || (parts[1] === undefined ? [0, im.w] : [nv(parts[1]), nv(parts[1]) + 1]))));
        const y = nv(parts[0]), x = parts[1] === undefined ? null : nv(parts[1]);
        if (x === null) return pyImg(V.crop(im, y, y + 1, 0, im.w));
        const i = (y * im.w + x) * im.ch;
        return im.ch === 1 ? im.data[i] : tup([im.data[i], im.data[i + 1], im.data[i + 2]]);
      },
      __repr__: () => `array(shape=(${im.h}, ${im.w}${im.ch === 3 ? ', 3' : ''}), dtype=uint8)`,
    };
    return o;
  };
  const imgOf = (x) => x?.__img || V.blank();
  const nums = (x) => (x?.__img ? [...x.__img.data.slice(0, 3)] : x instanceof PyTuple || Array.isArray(x) ? [...x].map(nv) : [nv(x)]);
  const blobObj = (b) => ({ __blob: b, __type: 'contour', __len__: () => b.pts.length, __getitem__: (i) => tup(b.pts[nv(i)]) });
  const cv2 = {
    COLOR_BGR2HSV: 40, COLOR_RGB2HSV: 41, COLOR_BGR2GRAY: 6, COLOR_RGB2GRAY: 7, COLOR_GRAY2BGR: 8, COLOR_BGR2RGB: 4, COLOR_RGB2BGR: 4, COLOR_RGBA2BGR: 3, COLOR_BGRA2BGR: 1,
    THRESH_BINARY: 0, THRESH_BINARY_INV: 1, THRESH_TRUNC: 2, THRESH_TOZERO: 3, THRESH_TOZERO_INV: 4, THRESH_OTSU: 8,
    RETR_EXTERNAL: 0, RETR_LIST: 1, RETR_TREE: 3, CHAIN_APPROX_SIMPLE: 2, CHAIN_APPROX_NONE: 1, FONT_HERSHEY_SIMPLEX: 0, LINE_AA: 16,
    VideoCapture: pyClass('VideoCapture', () => ({ read: () => tup([true, pyImg(V.grab(sim))]), isOpened: () => true, release: () => null, set: () => true, get: () => 0 })),
    cvtColor: ([img, code]) => {
      const im = imgOf(img), c = nv(code);
      return pyImg(c === 40 ? V.toHSV(im) : c === 41 ? V.toHSV(V.swapRB(im)) : c === 6 ? V.toGray(im) : c === 7 ? V.toGray(V.swapRB(im)) : c === 8 ? V.toBGR(im) : c === 4 ? V.swapRB(im) : im);
    },
    inRange: ([img, lo, hi]) => pyImg(V.inRange(imgOf(img), nums(lo), nums(hi))),
    threshold: ([img, t, maxv, type]) => { const [tt, m] = V.threshold(imgOf(img), nv(t), nv(maxv), nv(type)); return tup([fl(tt), pyImg(m)]); },
    GaussianBlur: ([img, k]) => pyImg(V.blur(imgOf(img), nums(k)[0] || 3)), blur: ([img, k]) => pyImg(V.blur(imgOf(img), nums(k)[0] || 3)), medianBlur: ([img, k]) => pyImg(V.blur(imgOf(img), nv(k) || 3)),
    erode: ([img]) => img, dilate: ([img]) => img,
    bitwise_and: ([a, b, ...rest]) => { const A = imgOf(a), M = rest.length ? imgOf(rest[0]) : imgOf(b); const out = { ...A, data: A.data.slice() }; for (let p = 0; p < A.w * A.h; p++) if (!M.data[p * M.ch]) for (let c = 0; c < A.ch; c++) out.data[p * A.ch + c] = 0; return pyImg(out); },
    bitwise_not: ([a]) => { const A = imgOf(a); return pyImg({ ...A, data: A.data.map((v) => 255 - v) }); },
    countNonZero: ([img]) => V.countNonZero(imgOf(img)),
    findContours: ([img]) => tup([V.findBlobs(imgOf(img), 4).map(blobObj), null]),
    contourArea: ([c]) => fl(c.__blob.area),
    boundingRect: ([c]) => { const b = c.__blob; return tup([b.x0, b.y0, b.x1 - b.x0 + 1, b.y1 - b.y0 + 1]); },
    minEnclosingCircle: ([c]) => { const b = c.__blob; return tup([tup([fl(b.sx / b.area), fl(b.sy / b.area)]), fl(Math.max(b.x1 - b.x0, b.y1 - b.y0) / 2)]); },
    // Like OpenCV: a contour gives its area moments; an image gives intensity moments (a 255 pixel counts 255).
    moments: ([c]) => {
      if (c.__blob) { const b = c.__blob; return new Map([['m00', fl(b.area)], ['m10', fl(b.sx)], ['m01', fl(b.sy)]]); }
      const im = imgOf(c);
      let m00 = 0, m10 = 0, m01 = 0;
      for (let y = 0; y < im.h; y++) for (let x = 0; x < im.w; x++) { const v = im.data[(y * im.w + x) * im.ch]; if (v) { m00 += v; m10 += x * v; m01 += y * v; } }
      return new Map([['m00', fl(m00)], ['m10', fl(m10)], ['m01', fl(m01)]]);
    },
    rectangle: ([img]) => img, circle: ([img]) => img, line: ([img]) => img, putText: ([img]) => img, drawContours: ([img]) => img, arrowedLine: ([img]) => img,
    imshow: () => null, waitKey: () => -1, destroyAllWindows: () => null, imwrite: () => true,
    resize: ([img]) => img, flip: ([img]) => img,
  };
  const picamera2 = {
    Picamera2: pyClass('Picamera2', () => {
      let size = [320, 240];
      return {
        create_preview_configuration: (a, k) => { const m = k?.get?.('main'); const s = m instanceof Map ? m.get('size') : null; if (s) size = [...s].map(nv); return new Map([['size', tup(size)]]); },
        create_still_configuration: () => new Map(), configure: () => null, start: () => null, stop: () => null, close: () => null,
        capture_array: () => pyImg(V.swapRB(V.grab(sim, size[0], size[1]))),   // Picamera2 gives RGB
      };
    }),
  };
  const numpy = {
    array: ([x]) => (x?.__img ? x : Array.isArray(x) || x instanceof PyTuple ? [...x] : x),
    uint8: (a) => a?.[0] ?? 0, int32: (a) => a?.[0] ?? 0, float32: (a) => a?.[0] ?? 0,
    mean: ([x]) => { const im = imgOf(x); let s = 0; for (const v of im.data) s += v; return fl(s / Math.max(1, im.data.length)); },
    zeros: () => pyImg(V.blank()), count_nonzero: ([x]) => V.countNonZero(imgOf(x)),
  };
  /** ESP32-CAM (MicroPython camera module): grayscale frames of 160 × 120 as bytes. */
  let camSize = [160, 120];
  const camera = {
    GRAYSCALE: 0, JPEG: 1, RGB565: 2, FRAME_QQVGA: 5, FRAME_QVGA: 8, FRAME_96X96: 1,
    // Frame size codes as in the ESP32 camera driver: QQVGA 160 × 120, QVGA 320 × 240, 96 × 96.
    init: (a, k) => { camSize = { 5: [160, 120], 8: [320, 240], 1: [96, 96] }[num(k?.get?.('framesize'), 5)] || [160, 120]; return true; },
    deinit: () => true, framesize: ([f]) => { camSize = { 5: [160, 120], 8: [320, 240], 1: [96, 96] }[nv(f)] || camSize; return null; }, pixformat: () => null,
    capture: () => [...V.toGray(V.grab(sim, camSize[0], camSize[1])).data],   // bytes: buf[i] is a number 0..255
  };

  // ---------------------------------------------------------------- serial ports (pyserial on the Pi, machine.UART)
  // Python bytes are plain strings here: b'..', .encode() and .decode() all give text, bytes([..]) a list.
  const bytesText = (b) => (Array.isArray(b) ? String.fromCharCode(...b.map((x) => nv(x) & 0xff)) : str(b));
  /**
   * Read up to n bytes (stop after `until` if given). Waits up to port.timeout ms for each byte (pyserial:
   * timeout=None waits forever). micro: MicroPython returns None when nothing came.
   */
  const readSome = function* (port, n, until, micro = false) {
    let out = '';
    let end = port.timeout === null ? Infinity : sim.t + port.timeout;
    while (out.length < n) {
      if (port.available()) {
        const c = port.read();
        out += String.fromCharCode(c);
        if (until !== null && c === until) break;
        continue;
      }
      if (sim.t >= end) break;
      yield { delay: Math.min(1, Math.max(0.05, end - sim.t)) };
    }
    return micro && !out ? null : out;
  };
  const serialMod = {
    SerialException: EXC.SerialException, SerialTimeoutException: EXC.SerialTimeoutException,
    PARITY_NONE: 'N', PARITY_EVEN: 'E', PARITY_ODD: 'O', STOPBITS_ONE: 1, STOPBITS_TWO: 2, EIGHTBITS: 8, SEVENBITS: 7,
    Serial: pyClass('Serial', (a, k, line) => {
      // serial.Serial(port, baudrate=9600, timeout=None): /dev/ttyACM0 / ttyUSB0 = a board on this Pi's USB,
      // /dev/serial0 = the GPIO UART (GPIO14 TXD, GPIO15 RXD).
      if (mcu.id !== 'bcm2711') throw new CodeError('pyserial runs on a computer (Raspberry Pi); on MicroPython use machine.UART', line, 1, 'ImportError');
      const path = kw(k, 'port', a[0], null);
      const baud = num(kw(k, 'baudrate', a[1], 9600));
      const to = kw(k, 'timeout', a[2], null);
      let port = null;
      const obj = {
        port: path === null ? null : str(path), baudrate: baud, timeout: to,
        get is_open() { return !!port?.open; },
        get in_waiting() { return port ? port.available() : 0; },
        get out_waiting() { return 0; },
        open: (args, kk, ln) => {
          port = sim.openDevice(str(obj.port), obj.baudrate, ln || line);
          port.timeout = obj.timeout === null || obj.timeout === undefined ? null : nv(obj.timeout) * 1000;
          return null;
        },
        close: () => { if (port) { port.open = false; if (!port.usbDev) port.clear(); } return null; },
        write: ([b]) => {
          if (!port?.open) throw new CodeError('Attempting to use a port that is not open', interp?.line || line, 1, 'SerialException');
          const t = bytesText(b);
          sim.root.uartSend(port, [...t].map((c) => c.charCodeAt(0) & 0xff));
          return t.length;
        },
        read: function* ([n]) { return port ? yield* readSome(port, n === undefined ? 1 : num(n), null) : ''; },
        readline: function* () { return port ? yield* readSome(port, Infinity, 10) : ''; },
        read_until: function* ([exp, size]) { return port ? yield* readSome(port, size === undefined || size === null ? Infinity : num(size), exp === undefined ? 10 : str(exp).charCodeAt(0)) : ''; },
        read_all: function* () { let s = ''; while (port?.available()) s += String.fromCharCode(port.read()); return s; },
        readlines: function* () { const out = []; for (;;) { const l = yield* readSome(port, Infinity, 10); if (!l) break; out.push(l); } return out; },
        inWaiting: () => (port ? port.available() : 0),
        reset_input_buffer: () => { port?.clear(); return null; },
        flushInput: () => { port?.clear(); return null; },
        reset_output_buffer: () => null, flushOutput: () => null, flush: () => null,
        setDTR: () => null, setRTS: () => null, dtr: true, rts: true,
        __enter__: () => obj, __exit__: () => { obj.close(); return false; },
      };
      if (obj.port !== null) obj.open([], null, line);
      return obj;
    }),
  };
  serialMod.tools = { list_ports: { comports: () => [] } };

  // ---------------------------------------------------------------- select / uselect (MicroPython): is a key waiting on stdin?
  const select = {
    POLLIN: 1, POLLOUT: 4, POLLHUP: 16, POLLERR: 8,
    poll: pyClass('poll', () => ({
      register: () => null, unregister: () => null, modify: () => null,
      poll: () => (sim.serialIn.length ? [tup([sys.stdin, 1])] : []),
      ipoll: () => (sim.serialIn.length ? [tup([sys.stdin, 1])] : []),
    })),
    select: ([r]) => tup([sim.serialIn.length ? [...r] : [], [], []]),
  };

  // ---------------------------------------------------------------- keyboard (the PyPI "keyboard" module, Linux / Raspberry Pi)
  // Keys come from the PC keyboard while "Keyboard → board" is on next to the Serial Monitor.
  const keyName = (k) => String(k).toLowerCase().replace(/^arrow ?/, '').replace(/^escape$/, 'esc').replace(/^return$/, 'enter').replace(/^spacebar$/, 'space');
  let keyRead = sim.keyPresses.length;
  const nextPress = function* (filter) {
    for (;;) {
      while (keyRead < sim.keyPresses.length) { const k = sim.keyPresses[keyRead++]; if (!filter || filter(k)) return k; }
      if (keyRead > sim.keyPresses.length) keyRead = sim.keyPresses.length;
      yield { delay: 15 };
    }
  };
  const keyboard = {
    is_pressed: ([k]) => sim.keys.has(keyName(str(k))),
    read_key: function* () { return yield* nextPress(); },
    wait: function* ([k]) { const want = k === undefined ? null : keyName(str(k)); yield* nextPress((x) => !want || x === want); return null; },
    on_press_key: ([k, cb]) => {
      const want = keyName(str(k));
      let seen = sim.keyPresses.length;
      tasks.push({ due: sim.t + 10, period: 10, run: function* () { while (seen < sim.keyPresses.length) { if (sim.keyPresses[seen++] === want) yield* call(cb, [want]); } } });
      return null;
    },
    on_press: ([cb]) => {
      let seen = sim.keyPresses.length;
      tasks.push({ due: sim.t + 10, period: 10, run: function* () { while (seen < sim.keyPresses.length) yield* call(cb, [sim.keyPresses[seen++]]); } });
      return null;
    },
  };

  return {
    attach(i) { interp = i; },
    /** A line typed into the Serial monitor (for input()). */
    readLine() {
      const k = sim.serialIn.indexOf(10);
      if (k < 0) return null;
      const chars = sim.serialIn.splice(0, k + 1);
      return String.fromCharCode(...chars).replace(/\r?\n$/, '');
    },
    /** Keep callbacks and timers running after the main program falls off the end (MicroPython REPL / signal.pause). */
    *idle() { while (tasks.length || watchers.length) yield* sleepMs(1000); },
    modules: {
      time, utime: time, machine, dht, neopixel, ssd1306, i2c_lcd: i2cLcd, lcd_i2c: i2cLcd, pico_i2c_lcd: i2cLcd, hcsr04, servo,
      random, urandom: random, math, sys, gc, micropython, network, signal, asyncio, uasyncio: asyncio, json, ujson: json,
      RPi, 'RPi.GPIO': GPIO, gpiozero,
      ...(mcu.id === 'bcm2711' ? { keyboard, adafruit_servokit, dronekit, drone: droneMod, cv2, picamera2, numpy, serial: serialMod } : { imu, bmp280, camera, select, uselect: select }),
      ...(mcu.id === 'bcm2711' ? rosModules() : {}),
      ...(mcu.id === 'bcm2711'
        ? { requests: lazy('requests'), socket: lazy('socket'), paho: lazy('paho'), 'paho.mqtt': lazyAt(() => getNet().paho.mqtt), 'paho.mqtt.client': lazyAt(() => getNet().paho.mqtt.client) }
        : { urequests: lazy('requests'), requests: lazy('requests'), umqtt: lazy('umqtt'), 'umqtt.simple': lazyAt(() => getNet().umqtt.simple), 'umqtt.robust': lazyAt(() => getNet().umqtt.robust), socket: lazy('socket'), usocket: lazy('socket'), ntptime: lazy('ntptime') }),
    },
  };
}

function noteFreq(n) {
  const m = String(n).match(/^([A-Ga-g])([#b]?)(\d)$/);
  if (!m) return 440;
  const idx = { C: -9, D: -7, E: -5, F: -4, G: -2, A: 0, B: 2 }[m[1].toUpperCase()] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0) + (Number(m[3]) - 4) * 12;
  return 440 * 2 ** (idx / 12);
}

/** Boards that run Python, and which flavour. */
export function pythonFlavor(mcu) {
  if (!mcu) return null;
  if (mcu.id === 'bcm2711') return 'rpi';
  if (mcu.langs?.includes('python')) return 'micropython';
  return null;
}

export { partDef };
